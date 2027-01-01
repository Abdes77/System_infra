// TS9BS08: `totals.sync` builds the stored totals of a tenant and keeps them up to date, in one loop
// per tenant that neither a schedule nor a second loop doubles, and that no count of runs ends. The
// jobs run through the real runner on scratch queues, with the sample type as the schema.
import { commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, pollUntil, withConn } from '@erp/db/testing';
import {
  drainOnce,
  type JobContext,
  jobByName,
  registeredJobs,
  registeredSchedules,
  runSchedules,
  syncSchedules,
} from '@erp/jobs';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { TOTALS_BATCH, TOTALS_SYNC_SECONDS } from '../../../records/src/rollup/index.ts';
import {
  lockTotals,
  setRollupState,
  storedRollups,
} from '../../../records/src/store/rollup/index.ts';
import {
  ACTOR,
  announce,
  buildAll,
  byId,
  definition,
  expectedRows,
  faults,
  horizonPast,
  idOf,
  inChange,
  putRecords,
  record,
  rollupOf,
  rowsOf,
  SOUND,
  startRollup,
  type TestRecord,
  trace,
} from '../../../records/test/rollup/support.ts';
import { registerServerJobs } from '../../src/index.ts';
import { syncTotals, TOTALS_SYNC_JOB } from '../../src/jobs/totals-sync.ts';
import { SLICE_MS } from '../../src/limits/bulk.ts';
import {
  auditOf,
  loopQueue,
  runByEvent,
  runs,
  seams,
  storeOf,
  TYPE,
  tenantWith,
  totalsJobs,
} from './totals-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const POLLING_SECONDS = 2;
/** How long a test of 60 seconds waits for the transactions of other test files to end. */
const HORIZON_MS = 30_000;
const f = (key: string) => idOf(TYPE, key);
const def = definition(TYPE, {
  dateField: f('date'),
  grain: 'day',
  dims: [f('choice')],
  measures: [f('number')],
});
const byChoice = definition(TYPE, { dims: [f('choice')], measures: [f('number')] });

const CHOICES = ['todo', 'doing', 'done'];
const many = (count: number): TestRecord[] =>
  Array.from({ length: count }, (_, i) =>
    record({ date: `2026-03-0${(i % 4) + 1}`, choice: CHOICES[i % 3], number: i }),
  );

/** The stored rows are what the records contribute, and agree with their members. */
async function expectRows(db: TenantDb, id: string, d: typeof def, records: TestRecord[]) {
  expect(await rowsOf(db, id)).toEqual(expectedRows(TYPE, d, records));
  expect(await faults(db, id)).toEqual(SOUND);
}

/** A live rollup over `records`. */
async function live(db: TenantDb, d: typeof def, records: TestRecord[]): Promise<string> {
  await putRecords(db, TYPE, records);
  const id = await startRollup(db, d);
  await buildAll(db, id, TYPE);
  return id;
}

/** Whether a record is counted with its present version. */
const isIn = async (db: TenantDb, rollupId: string, recordId: string, version: number) =>
  (
    await db.read((tx) =>
      tx.query(
        `select 1 from tenant.totals_rollup_members
          where tenant_id = $1::uuid and rollup_id = $2::uuid and record_id = $3::uuid
            and version = $4::int`,
        [tx.tenantId, rollupId, recordId, version],
      ),
    )
  ).length === 1;

/**
 * Whether some transaction holds the tenant's lock on its stored totals. Read from the database's
 * list of locks: asking by taking the lock would take it from the run that is to hold it, which
 * then ends with nothing done (a key of 64 bits is listed as two halves, the high one first).
 */
const lockHeld = async (db: TenantDb): Promise<boolean> =>
  (
    await db.read((tx) =>
      tx.query(
        `select 1 from pg_locks l
          where l.locktype = 'advisory' and l.granted and l.objsubid = 1
            and l.database = (select d.oid from pg_database d where d.datname = current_database())
            and ((l.classid::bigint << 32) | l.objid::bigint)
                  = hashtextextended('erp.totals:' || ($1::uuid)::text, 0)`,
        [tx.tenantId],
      ),
    )
  ).length > 0;

const processed = async (db: TenantDb, event: string): Promise<boolean> => {
  const [row] = await db.read((tx) =>
    tx.query<{ done: boolean }>(
      `select processed_at is not null as done from tenant.outbox where id = $1::uuid
        union all select processed_at is not null from tenant.outbox_v2 where id = $1::uuid`,
      [event],
    ),
  );
  return row?.done === true;
};

totalsJobs();
const loop = loopQueue(TOTALS_SYNC_JOB);
afterAll(async () => {
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.schedules where name = $1', [TOTALS_SYNC_JOB]),
  );
});
afterEach(() => {
  delete seams.sliceMs;
  vi.restoreAllMocks();
});

describe('totals.sync', () => {
  it('registerServerJobs() again defines nothing twice; queue bulk, its own feature, every 60 seconds', () => {
    const before = registeredJobs().map((j) => j.name);
    registerServerJobs();
    expect(registeredJobs().map((j) => j.name)).toEqual(before);
    for (const [name, feature, everySeconds] of [
      ['totals.sync', 'totals.rollups', 60],
      ['totals.check', 'core', 86_400],
    ] as const) {
      expect(before.filter((n) => n === name)).toHaveLength(1);
      expect(jobByName(name)).toMatchObject({ queue: 'bulk', feature });
      expect(registeredSchedules().filter((s) => s.job.name === name)).toEqual([
        { name, job: jobByName(name), everySeconds },
      ]);
    }
  });

  it('sync-end-to-end: a rollup becomes live, then saves, a delete and an undelete through a store are in after the next run', async () => {
    const db = await tenantWith('on');
    const records = many(TOTALS_BATCH + 200);
    await putRecords(db, TYPE, records);
    const id = await startRollup(db, def);
    expect((await runByEvent(db, TOTALS_SYNC_JOB)).outcomes).toEqual(['done']);
    expect((await rollupOf(db, id)).state).toBe('live');
    await expectRows(db, id, def, records);

    const store = storeOf(db);
    const [first, second, third] = records as [TestRecord, TestRecord, TestRecord];
    const created = record({ date: '2026-04-01', choice: 'todo', number: 7 });
    await store.create(TYPE.id, { id: created.id, values: byId(TYPE, created.values) });
    first.values = { ...first.values, choice: 'done', number: 5_000 };
    await store.update(TYPE.id, first.id, {
      expectedVersion: 1,
      values: byId(TYPE, { choice: 'done', number: 5_000 }),
    });
    await store.remove(TYPE.id, second.id, { expectedVersion: 1 });
    await store.remove(TYPE.id, third.id, { expectedVersion: 1 });
    second.deleted = true;
    third.deleted = true;
    await loop.start(db);
    expect(await loop.next(db)).toMatchObject({ outcome: 'again' });
    await expectRows(db, id, def, [...records, created]);

    // The store has no undelete: the row and its event, as the write path takes them.
    third.deleted = false;
    await putRecords(db, TYPE, [{ ...third, version: 3 }]);
    await commitChange(db, {
      actor: ACTOR,
      action: 'totalstest.restore',
      object: { kind: 'test', id: third.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => [
        { topic: 'record.restored', payload: { typeId: TYPE.id, id: third.id, version: 3 } },
      ],
    });
    // Only a pass that begins after every older transaction of the shared database has ended
    // leaves nothing to do for the next run.
    await horizonPast(db, HORIZON_MS);
    await loop.next(db);
    await expectRows(db, id, def, [...records, created]);
    expect(await isIn(db, id, third.id, 3)).toBe(true);

    // Counts only, and nothing at all for a run with nothing to do.
    const audit = await auditOf(db, TOTALS_SYNC_JOB);
    for (const detail of audit) {
      expect(Object.values(detail).every((n) => typeof n === 'number')).toBe(true);
    }
    const before = await trace(db, id);
    expect(await loop.next(db)).toMatchObject({ outcome: 'again', delay: TOTALS_SYNC_SECONDS });
    expect(runs.at(-1)?.changes).toEqual([]);
    expect(await trace(db, id)).toEqual(before);
    expect(await auditOf(db, TOTALS_SYNC_JOB)).toHaveLength(audit.length);
  }, 60_000);

  it('sync-with-event: started by an event it ends without `again` with work left, and its event is processed', async () => {
    const db = await tenantWith('on');
    await putRecords(db, TYPE, many(TOTALS_BATCH + 10));
    const id = await startRollup(db, def);
    seams.sliceMs = 0;
    const { event, outcomes } = await runByEvent(db, TOTALS_SYNC_JOB);
    expect(outcomes).toEqual(['done']);
    expect(runs.at(-1)).toMatchObject({ tenantId: db.tenantId, left: true });
    expect((await rollupOf(db, id)).state).toBe('building');
    expect(await processed(db, event)).toBe(true);
  }, 60_000);

  it('sync-drain: the same through `drainOnce`: the schedule starts the loop, which builds and then waits', async () => {
    const db = await tenantWith('on');
    const records = many(2 * TOTALS_BATCH + 10);
    await putRecords(db, TYPE, records);
    const id = await startRollup(db, def);
    seams.sliceMs = 0;
    const drain = () =>
      drainOnce({
        budgetMs: 15_000,
        role: 'client',
        kind: 'worker',
        queues: ['bulk'],
        dispatch: true,
        workerIds: [],
        schema: loop.scratch.schema,
        databaseIds: ['main'],
        tenantIds: [db.tenantId],
        scheduleNames: [TOTALS_SYNC_JOB],
        superviseIntervalSeconds: 1,
      });
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.schedules where name = $1', [TOTALS_SYNC_JOB]),
    );
    const pass = await drain();
    expect(pass).toMatchObject({ ran: true, failed: 0 });
    expect(pass.jobs).toBeGreaterThan(2);
    expect((await rollupOf(db, id)).state).toBe('live');
    await expectRows(db, id, def, records);
    expect(await loop.waiting(db)).toEqual([
      expect.objectContaining({ delay: TOTALS_SYNC_SECONDS }),
    ]);
  }, 60_000);

  it('sync-overlap: two runs at once: one works, the other finds the lock taken and changes nothing, rows are right and one loop goes on', async () => {
    const db = await tenantWith('on');
    const records = many(50);
    await putRecords(db, TYPE, records);
    const id = await startRollup(db, def);
    await loop.start(db, 0);
    await loop.start(db, 1);
    const [one, two] = [await loop.take(db, 0), await loop.take(db, 1)];

    // The rollup's row is held, so the first run stops inside its change, with the tenant's lock.
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = () => {};
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    const holder = inChange(db, async (tx) => {
      await tx.query(
        'select 1 from tenant.totals_rollups where tenant_id = $1::uuid and id = $2::uuid for update',
        [tx.tenantId, id],
      );
      held();
      await released;
    });
    await holding;
    const first = loop.run(one);
    try {
      await pollUntil(() => lockHeld(db));
      // Held by the first run: nobody else gets it.
      await expect(inChange(db, (tx) => lockTotals(tx, 'try'))).rejects.toThrow();
      const before = await trace(db, id);
      expect(await loop.run(two)).toBe('again');
      expect(runs.at(-1)).toMatchObject({ left: true, changes: [] });
      expect(await trace(db, id)).toEqual(before);
    } finally {
      release();
    }
    await holder;
    expect(await first).toBe('again');
    expect((await rollupOf(db, id)).state).toBe('live');
    await expectRows(db, id, def, records);

    // Both queued a continuation; the next run finds the other's key taken.
    expect((await loop.waiting(db)).map((w) => w.n).sort()).toEqual([1, 2]);
    await loop.next(db);
    expect(await loop.waiting(db)).toHaveLength(1);
    await loop.next(db);
    expect(await loop.waiting(db)).toHaveLength(1);
  }, 60_000);

  it('sync-schedule: the schedule queues for a tenant with the key only; the loop ends when no rollup is left', async () => {
    const db = await tenantWith('on');
    const without = await tenantWith('off');
    const id = await live(db, def, many(20));
    const due = async () => {
      await syncSchedules(loop.scratch.queue, { scheduleNames: [TOTALS_SYNC_JOB] });
      await withConn('dispatch', 'tenant', (c) =>
        c.query(`update jobs.schedules set next_run_at = now() - interval '1 s' where name = $1`, [
          TOTALS_SYNC_JOB,
        ]),
      );
      return runSchedules(loop.scratch.queue, {
        scheduleNames: [TOTALS_SYNC_JOB],
        tenantIds: [db.tenantId, without.tenantId],
      });
    };
    expect(await due()).toMatchObject({ claimed: 1, sent: 1 });
    expect(await loop.waiting(without)).toEqual([]);
    expect((await loop.waiting(db)).map((w) => w.n)).toEqual([0]);
    await loop.next(db);
    expect(await loop.waiting(db)).toMatchObject([{ n: 1, delay: TOTALS_SYNC_SECONDS }]);
    await loop.next(db);
    expect(await loop.waiting(db)).toMatchObject([{ n: 2, delay: TOTALS_SYNC_SECONDS }]);

    // Started again beside the living loop: one of the two ends.
    expect(await due()).toMatchObject({ claimed: 1, sent: 1 });
    await loop.next(db);
    await loop.next(db);
    expect(await loop.waiting(db)).toHaveLength(1);

    await inChange(db, async (tx) => {
      await lockTotals(tx);
      await setRollupState(tx, [id], 'disabled', 'unused');
    });
    expect(await loop.next(db)).toMatchObject({ outcome: 'done' });
    expect(await loop.waiting(db)).toEqual([]);
    expect(await rollupOf(db, id)).toMatchObject({ memberCount: 0, rowCount: 0 });
    expect(await rowsOf(db, id)).toEqual([]);
  }, 60_000);

  it('sync-burst: after more changes than five slices hold a single save is in within 30 s, no run pauses before upkeep is done, and the loop goes on', async () => {
    const db = await tenantWith('on');
    const records = many(5 * TOTALS_BATCH + 500);
    const id = await live(db, def, records);
    const store = storeOf(db);
    const saved = records[0] as TestRecord;
    let version = 1;
    const save = async (number: number) => {
      saved.values = { ...saved.values, number };
      const values = byId(TYPE, { number });
      await store.update(TYPE.id, saved.id, { expectedVersion: version, values });
      version += 1;
      saved.version = version;
    };
    /** Runs until the save is in; the seconds it waited, with the pauses and the queue's polling. */
    const secondsUntilIn = async () => {
      let seconds = 0;
      while (!(await isIn(db, id, saved.id, version))) {
        const ran = await loop.next(db);
        if (!ran) throw new Error('the loop ended');
        seconds += ran.delay + POLLING_SECONDS + ran.ms / 1000;
      }
      return seconds;
    };
    const burst = async () => {
      version += 1;
      for (const r of records) r.version = version;
      for (let i = 0; i < records.length; i += TOTALS_BATCH) {
        const part = records.slice(i, i + TOTALS_BATCH);
        for (const r of part) r.values = { ...r.values, number: Number(r.values.number) + 1 };
        await putRecords(db, TYPE, part);
        await announce(
          db,
          TYPE,
          part.map((r) => r.id),
        );
      }
    };

    // A slice of one batch each, so that the burst needs more than five.
    seams.sliceMs = 0;
    await loop.start(db);
    await loop.next(db);
    await burst();
    await save(1_000_000);
    const since = runs.length;
    expect(await secondsUntilIn()).toBeLessThan(30);
    while (runs.at(-1)?.left) await loop.next(db);
    const slices = runs.slice(since);
    expect(slices.filter((r) => r.left).length).toBeGreaterThanOrEqual(5);
    expect(slices.at(-1)?.left).toBe(false);
    await expectRows(db, id, def, records);
    // The pause only now, and the loop goes on: a save made right after a run waits it out once.
    expect(await loop.waiting(db)).toMatchObject([{ delay: TOTALS_SYNC_SECONDS }]);
    await save(2_000_000);
    const waited = await secondsUntilIn();
    expect(waited).toBeGreaterThan(TOTALS_SYNC_SECONDS);
    expect(waited).toBeLessThan(30);
    // Also when each of its runs takes the whole slice.
    expect(TOTALS_SYNC_SECONDS + POLLING_SECONDS + 1 + SLICE_MS / 1000).toBeLessThan(30);

    // The same with a build going on: another burst, then a rollup to build, then a save.
    await burst();
    const second = await startRollup(db, byChoice);
    await save(3_000_000);
    const from = runs.length;
    expect(await secondsUntilIn()).toBeLessThan(30);
    while ((await rollupOf(db, second)).state === 'building') {
      expect((await loop.next(db))?.outcome).toBe('again');
      // A save in the middle of the build is in after the next runs, without a pause.
      if (runs.at(-1)?.changes.some((c) => c.built) && saved.values.number === 3_000_000) {
        await save(4_000_000);
        expect(await secondsUntilIn()).toBeLessThan(30);
        expect((await rollupOf(db, second)).state).toBe('building');
      }
    }
    expect(saved.values.number).toBe(4_000_000);
    const built = runs.slice(from);
    expect(built.slice(0, -1).every((r) => r.left)).toBe(true);
    // No run built before the burst was in.
    const firstBuild = built.findIndex((r) => r.changes.some((c) => c.built));
    expect(firstBuild).toBeGreaterThanOrEqual(5);
    while (runs.at(-1)?.left) await loop.next(db);
    await expectRows(db, id, def, records);
    await expectRows(db, second, byChoice, records);
    expect(await loop.waiting(db)).toMatchObject([{ delay: TOTALS_SYNC_SECONDS }]);
  }, 120_000);

  it('a transaction with more changes than a slice holds: the run goes on past its end, so the next one never starts at the same place', async () => {
    const db = await tenantWith('on');
    const records = many(3 * TOTALS_BATCH + 100);
    const id = await live(db, def, records);
    for (const r of records) r.values = { ...r.values, number: 1 };
    await putRecords(
      db,
      TYPE,
      records.map((r) => ({ ...r, version: 2 })),
    );
    const txid = await announce(
      db,
      TYPE,
      records.map((r) => r.id),
    );
    // A cursor stops at the horizon: it reaches this transaction once every older one has ended.
    await horizonPast(db, HORIZON_MS);
    seams.sliceMs = 0;
    await loop.start(db);
    // The first run stops inside the transaction, the second begins there and ends the pass.
    await loop.next(db);
    expect(await rollupOf(db, id)).toMatchObject({ cursorTxid: txid });
    expect(runs.at(-1)?.left).toBe(true);
    await loop.next(db);
    expect((await rollupOf(db, id)).cursorTxid).toBeGreaterThan(txid);
    expect(runs.at(-1)?.left).toBe(false);
    await expectRows(db, id, def, records);
  }, 60_000);

  it('one run with time for both: upkeep first, then building, five batches in a change', async () => {
    const db = await tenantWith('on');
    const records = many(6 * TOTALS_BATCH);
    const id = await live(db, def, records);
    await announce(db, TYPE, [records[0]?.id as string]);
    const second = await startRollup(db, byChoice);
    seams.sliceMs = 60_000;
    await loop.start(db);
    expect(await loop.next(db)).toMatchObject({ outcome: 'again' });
    const changes = runs.at(-1)?.changes ?? [];
    expect(changes[0]).toMatchObject({ synced: 2 });
    expect(changes.slice(1).every((c) => c.synced === undefined)).toBe(true);
    const sizes = changes.slice(1).map((c) => c.built ?? 0);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(records.length);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(5 * TOTALS_BATCH);
    await expectRows(db, id, def, records);
    await expectRows(db, second, byChoice, records);
  }, 60_000);

  it('a value the database refuses sets its rollup `failed` and deletes its data; the others go on, and the log holds the code only', async () => {
    const logged: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args.join(' ')));
    const db = await tenantWith('on');
    const records = many(30);
    const bad = await live(db, def, records);
    const good = await startRollup(db, byChoice);
    const secret = `no date ${newId()}`;
    (records[3] as TestRecord).values.date = secret;
    (records[3] as TestRecord).version = 2;
    await putRecords(db, TYPE, [records[3] as TestRecord]);
    await announce(db, TYPE, [records[3]?.id as string]);
    await loop.start(db);
    expect(await loop.next(db)).toMatchObject({ outcome: 'again' });
    expect(await rollupOf(db, bad)).toMatchObject({
      state: 'failed',
      reason: 'data',
      memberCount: 0,
      rowCount: 0,
    });
    expect((await rollupOf(db, good)).state).toBe('live');
    await expectRows(db, good, byChoice, records);
    const lines = logged.filter((l) => l.startsWith('totals.'));
    expect(lines).toEqual([
      expect.stringMatching(
        /^totals\.data_error \{"tenantId":"[0-9a-f-]{36}","rollupId":"[0-9a-f-]{36}","code":"22[0-9A-Z]{3}"\}$/,
      ),
    ]);
    expect(logged.join('\n')).not.toContain(secret);
    expect(JSON.stringify(await auditOf(db, TOTALS_SYNC_JOB))).not.toContain(secret);
  }, 60_000);

  // TS9BS16: such a rollup failed every run before the others were reached, until the daily check.
  it('a rollup whose stored rows lack what a member is taken from is replaced; the others go on, and the log holds ids only', async () => {
    const logged: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args.join(' ')));
    const db = await tenantWith('on');
    const records = many(30);
    const damaged = await live(db, def, records);
    const good = await live(db, byChoice, []);
    await inChange(db, (tx) =>
      tx.query(
        `delete from tenant.totals_rollup_rows where tenant_id = $1::uuid and rollup_id = $2::uuid`,
        [tx.tenantId, damaged],
      ),
    );
    const [gone] = records as [TestRecord];
    gone.deleted = true;
    await storeOf(db).remove(TYPE.id, gone.id, { expectedVersion: 1 });
    await loop.start(db);
    expect(await loop.next(db)).toMatchObject({ outcome: 'again' });
    expect(await rollupOf(db, damaged)).toMatchObject({ state: 'disabled', reason: 'mismatch' });
    expect(runs.at(-1)?.changes).toContainEqual({ rebuilt: 1 });
    // The other one was kept up to date by the same run.
    await expectRows(db, good, byChoice, records);
    expect(logged.filter((l) => l.startsWith('totals.'))).toEqual([
      expect.stringMatching(
        /^totals\.mismatch \{"tenantId":"[0-9a-f-]{36}","rollupId":"[0-9a-f-]{36}","kind":"apply"\}$/,
      ),
    ]);
    // The definition is built anew, from the records.
    await loop.next(db);
    const anew = (await db.read((tx) => storedRollups(tx, { states: ['live'] }))).find(
      (r) => r.defHash === def.defHash,
    );
    expect(anew?.id).not.toBe(damaged);
    await expectRows(db, anew?.id as string, def, records);
    expect((await rollupOf(db, damaged)).memberCount).toBe(0);
  }, 60_000);

  // TS9BS16 (review): the replacement is a change of its own, so the rollup is read again under the lock.
  it('a rollup with damaged rows that staff switch off just before it is replaced stays off: no new one is made', async () => {
    const logged: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args.join(' ')));
    const db = await tenantWith('on');
    const records = many(5);
    const id = await live(db, def, records);
    await inChange(db, (tx) =>
      tx.query(
        `delete from tenant.totals_rollup_rows where tenant_id = $1::uuid and rollup_id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    await storeOf(db).remove(TYPE.id, records[0]?.id as string, { expectedVersion: 1 });
    // The change that finds the damage is rolled back; staff's "off" commits before the next one.
    const failures: string[] = [];
    const ctx: JobContext = {
      job: TOTALS_SYNC_JOB,
      tenantId: db.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db,
      actor: ACTOR,
      idempotencyKey: `${TOTALS_SYNC_JOB}:${db.tenantId}:test`,
      commit: async (change) => {
        try {
          return await commitChange(db, change);
        } catch (error) {
          failures.push((error as Error).name);
          if (failures.length === 1) {
            await inChange(db, async (tx) => {
              await lockTotals(tx);
              await setRollupState(tx, [id], 'disabled', 'staff');
            });
          }
          throw error;
        }
      },
    };
    expect(await syncTotals(ctx, seams)).toEqual({ again: { afterSeconds: 0, loop: true } });
    expect(failures).toEqual(['TotalsMismatch', 'TotalsBusy']);
    const left = await db.read((tx) => storedRollups(tx));
    expect(left.map((r) => [r.id, r.state, r.reason])).toEqual([[id, 'disabled', 'staff']]);
    expect(logged.filter((l) => l.startsWith('totals.'))).toEqual([]);
  }, 60_000);

  it('a rollup whose definition the schema gives another hash is replaced, and the new one is built in the same run', async () => {
    const db = await tenantWith('on');
    const records = many(40);
    const id = await live(db, def, records);
    await inChange(db, (tx) =>
      tx.query(
        `update tenant.totals_rollups set def_hash = 'old' where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    await loop.start(db);
    await loop.next(db);
    expect(await rollupOf(db, id)).toMatchObject({
      state: 'disabled',
      reason: 'config',
      rowCount: 0,
    });
    const [anew] = await db.read((tx) => storedRollups(tx, { states: ['live'] }));
    expect(anew).toMatchObject({ defHash: def.defHash });
    await expectRows(db, anew?.id as string, def, records);
    expect(await loop.waiting(db)).toMatchObject([{ delay: TOTALS_SYNC_SECONDS }]);
  }, 60_000);
});
