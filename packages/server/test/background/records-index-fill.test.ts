// T02BS13: the job `records.index.fill` (docs/design/part-02.md 2.16 and section 4, "Jobs"). A
// publish that flags a field starts it through `config.published`; it fills in runs of 5 seconds
// that follow each other at once until every flagged field is ready, waits 60 seconds (one
// delayed run, no spinning) while part 1's 60-second rule holds the field, is scheduled every
// 3,600 seconds, runs the same in drain mode (`drainOnce`), and never loses a save made between
// or during its runs. Every case runs in the layout of the run (`pnpm test:legacy` runs it in
// `legacy`).
import { commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { type ScratchQueue, scratchQueue } from '@erp/db/testing';
import {
  configureJobs,
  drainOnce,
  jobByName,
  jobEvent,
  registeredSchedules,
  subscribersOf,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { testIndexTable, testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  fillTenantIndexOnce,
  RECORD_INDEX_FILL_JOB,
  type RecordIndexFillOptions,
  type RecordIndexFillRun,
  registerRecordIndexFillJob,
} from '../../src/jobs/records-index-fill.ts';
import {
  asRole,
  dropTenants,
  entriesAndExpected,
  type FillTenant,
  fillTenant,
  flagIndexed,
  insertRecords,
  stateOf,
  storeOf,
} from './records-index-fill-support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

// The clock of the 60-second rule: `offset.ms` after the real time.
const offset = { ms: 61_000 };
const runs: RecordIndexFillRun[] = [];
const hooks = new Map<string, (run: RecordIndexFillRun) => Promise<void>>();
/** Read at every run: the clock, the run's time and a hook per tenant. */
const seams: RecordIndexFillOptions = {
  now: () => new Date(Date.now() + offset.ms),
  async onRun(run) {
    runs.push(run);
    await hooks.get(run.tenantId)?.(run);
  },
};

const tenants: string[] = [];
const make = async (): Promise<FillTenant> => {
  const t = await fillTenant();
  tenants.push(t.tenantId);
  // The provision's own `config.published`: a run with nothing flagged.
  await runJobsUntilIdle({ tenantIds: [t.tenantId] });
  return t;
};
const runsOf = (tenantId: string) => runs.filter((r) => r.tenantId === tenantId);
const outcomesOf = (ran: Awaited<ReturnType<typeof runJobsUntilIdle>>) =>
  ran.filter((r) => r.job === RECORD_INDEX_FILL_JOB).map((r) => r.outcome);

/** Starts the job for the tenant with the event `job.records.index.fill`. */
async function startFill(db: TenantDb, payload: { restoreRun?: string } = {}): Promise<void> {
  await commitChange(db, {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'rif.enqueue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(RECORD_INDEX_FILL_JOB, payload)],
  });
}

const expectFilled = async (t: FillTenant, fieldId: string) => {
  expect(await stateOf(t, fieldId)).toMatchObject({ ready: true });
  const { entries, expected } = await entriesAndExpected(t, fieldId);
  expect(entries.length).toBe(expected.length);
  expect(entries).toEqual(expected);
};

beforeAll(() => {
  resetJobs();
  // The test's seams first; `registerServerJobs()` then keeps this definition.
  registerRecordIndexFillJob(seams);
  registerServerJobs();
});

afterAll(async () => {
  await closeJobsHarness();
  await dropTenants(tenants);
  resetJobs();
}, 60_000);

describe('records.index.fill', () => {
  it('is on queue bulk with feature core, takes config.published and is scheduled every 3,600 seconds', () => {
    const job = jobByName(RECORD_INDEX_FILL_JOB);
    expect(job).toMatchObject({ queue: 'bulk', feature: 'core' });
    expect(subscribersOf('config.published')).toContain(job);
    const schedule = registeredSchedules().find((s) => s.name === 'records.index.fill');
    expect(schedule?.everySeconds).toBe(3_600);
    expect(schedule?.job).toBe(job);
  });

  it('a publish that flags a field starts it; run by runJobsUntilIdle the field is ready with the entries of indexValueSql for every record', async () => {
    const t = await make();
    await insertRecords(t, 2_500);
    offset.ms = 61_000;
    await flagIndexed(t, [t.fields.n1]);
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(outcomesOf(ran).at(-1)).toBe('done');
    expect(outcomesOf(ran).every((o) => o === 'done' || o === 'again')).toBe(true);
    await expectFilled(t, t.fields.n1);
    // Four records of five have a value.
    expect((await entriesAndExpected(t, t.fields.n1)).entries).toHaveLength(2_000);
    expect(await stateOf(t, t.fields.n2)).toBeNull();
    for (const run of runsOf(t.tenantId)) expect(run.ms).toBeLessThan(20_000);
  }, 120_000);

  it('a tenant with nothing to fill costs the state-row query and one ensure', async () => {
    const t = await make();
    await flagIndexed(t, [t.fields.n1]);
    offset.ms = 61_000;
    await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(await stateOf(t, t.fields.n1)).toMatchObject({ ready: true });

    // A handle whose read transactions are counted; a write would add an audit row.
    const counted = getTenantDb(t.tenantId);
    const counts = { reads: 0 };
    const read = counted.read.bind(counted);
    (counted as { read: TenantDb['read'] }).read = (fn) => {
      counts.reads++;
      return read(fn);
    };
    const audits = () =>
      asRole<{ n: string }>(
        'admin',
        t.tenantId,
        `select count(*)::text as n from tenant.audit_log where action like 'record_index.%'`,
      );
    const auditsBefore = await audits();
    const run = await fillTenantIndexOnce(counted, { now: seams.now });
    expect(run.fill).toMatchObject({ pages: 0, done: true, waiting: false });
    expect(run.ensured).toBe(0);
    // Pass 1 reads the state rows once; the fill finds no open row with one more query.
    expect(counts).toEqual({ reads: 2 });
    expect(await audits()).toEqual(auditsBefore);
  }, 60_000);

  it('waits with one delayed run while the 60-second rule holds the field, then fills it', async () => {
    const t = await make();
    await insertRecords(t, 300);
    offset.ms = 0;
    await flagIndexed(t, [t.fields.n2]);
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    // One run, which asked to be run again after 60 seconds: the harness does not wait for it,
    // and nothing ran in between.
    expect(outcomesOf(ran)).toEqual(['again']);
    expect(runsOf(t.tenantId).at(-1)?.fill).toMatchObject({ waiting: true, done: false, pages: 0 });
    expect(await stateOf(t, t.fields.n2)).toMatchObject({ ready: false, fill_after: null });

    // A minute later (the clock) the next run fills it.
    offset.ms = 61_000;
    await startFill(t.db);
    const later = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(outcomesOf(later)).toEqual(['done']);
    await expectFilled(t, t.fields.n2);
  }, 60_000);

  it('the event of a restore that kept deletions: their entries go, and the log says so once, however often the event runs', async () => {
    const t = await make();
    const ids = await insertRecords(t, 2_500);
    offset.ms = 61_000;
    await flagIndexed(t, [t.fields.n1]);
    await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    await expectFilled(t, t.fields.n1);
    // What the swap of a restore leaves: records that are deleted, with the entries of the restore point.
    const gone = ids.slice(1, 4);
    await asRole(
      'migrator',
      t.tenantId,
      `update ${testRecordTable()} set deleted_at = now()
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [t.tenantId, gone],
    );
    const entriesOfGone = async () =>
      (
        await asRole<{ n: number }>(
          'admin',
          t.tenantId,
          `select count(*)::int as n from ${testIndexTable()}
            where tenant_id = $1::uuid and record_id = any($2::uuid[])`,
          [t.tenantId, gone],
        )
      )[0]?.n;
    expect(await entriesOfGone()).toBe(3);
    // A second field waits to be filled, so the event of the restore runs more than once.
    offset.ms = 0;
    await flagIndexed(t, [t.fields.n2]);
    expect(outcomesOf(await runJobsUntilIdle({ tenantIds: [t.tenantId] }))).toEqual(['again']);
    offset.ms = 61_000;
    seams.runMs = 0;
    const restoreRun = newId();
    try {
      await startFill(t.db, { restoreRun });
      const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
      expect(outcomesOf(ran).filter((o) => o === 'again').length).toBeGreaterThan(0);
      expect(outcomesOf(ran).at(-1)).toBe('done');
    } finally {
      delete seams.runMs;
    }
    expect(await entriesOfGone()).toBe(0);
    await expectFilled(t, t.fields.n1);
    await expectFilled(t, t.fields.n2);
    // One entry of the tenant's log and one event, of the run that deleted them; none of the later runs.
    const said = await asRole<{ object_id: string; detail: unknown }>(
      'admin',
      t.tenantId,
      `select object_id, detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'tenant.restore.deleted_kept'`,
      [t.tenantId],
    );
    expect(said).toEqual([{ object_id: restoreRun, detail: { runId: restoreRun, indexRows: 3 } }]);

    // The same event started again finds nothing and writes nothing.
    await startFill(t.db, { restoreRun });
    expect(outcomesOf(await runJobsUntilIdle({ tenantIds: [t.tenantId] }))).toEqual(['done']);
    const again = await asRole<{ n: number }>(
      'admin',
      t.tenantId,
      `select count(*)::int as n from tenant.audit_log
        where tenant_id = $1::uuid and action = 'tenant.restore.deleted_kept'`,
      [t.tenantId],
    );
    expect(again).toEqual([{ n: 1 }]);
  }, 120_000);

  it('records created, updated and deleted by the store between two runs end with the right entries', async () => {
    const t = await make();
    const ids = await insertRecords(t, 3_500);
    offset.ms = 61_000;
    // One page per run, so the saves fall between runs, before and after `fill_after`.
    seams.runMs = 0;
    let saved = false;
    hooks.set(t.tenantId, async (run) => {
      if (saved || run.fill.pages === 0) return;
      saved = true;
      const state = await stateOf(t, t.fields.n1);
      expect(state?.ready).toBe(false);
      const flagged = await storeOf(t);
      const before = ids[10] as string; // in the filled page
      const after = ids[2_900] as string; // not filled yet
      const edit = async (id: string, values: Record<string, unknown>) => {
        const row = await flagged.get(t.typeId, id);
        await flagged.update(t.typeId, id, { expectedVersion: row?.version ?? 1, values });
      };
      const drop = async (id: string) => {
        const row = await flagged.get(t.typeId, id);
        await flagged.remove(t.typeId, id, { expectedVersion: row?.version ?? 1 });
      };
      await edit(before, { [t.fields.n1]: 777_001 });
      await edit(after, { [t.fields.n1]: 777_002 });
      await edit(ids[11] as string, { [t.fields.n1]: null });
      await edit(ids[2_901] as string, { [t.fields.n1]: null });
      await edit(ids[0] as string, { [t.fields.n1]: 777_003 }); // had no value
      await drop(ids[12] as string);
      await drop(ids[2_902] as string);
      for (let i = 0; i < 5; i++) {
        await flagged.create(t.typeId, { values: { [t.fields.n1]: 888_000 + i } });
      }
    });
    try {
      await flagIndexed(t, [t.fields.n1]);
      const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
      expect(saved).toBe(true);
      // Four pages and the page that made the field ready, one run each.
      expect(outcomesOf(ran).filter((o) => o === 'again').length).toBeGreaterThanOrEqual(4);
      expect(outcomesOf(ran).at(-1)).toBe('done');
    } finally {
      hooks.delete(t.tenantId);
      delete seams.runMs;
    }
    await expectFilled(t, t.fields.n1);
    const { entries } = await entriesAndExpected(t, t.fields.n1);
    expect(entries).toContain(`${ids[10]}=777001`);
    expect(entries).toContain(`${ids[2_900]}=777002`);
    expect(entries).toContain(`${ids[0]}=777003`);
    for (const gone of [ids[11], ids[12], ids[2_901], ids[2_902]]) {
      expect(entries.some((e) => e.startsWith(`${gone}=`))).toBe(false);
    }
  }, 120_000);

  it('saves racing the pages of the fill are never lost from the index', async () => {
    const t = await make();
    const ids = await insertRecords(t, 3_000);
    offset.ms = 61_000;
    seams.runMs = 0;
    await flagIndexed(t, [t.fields.n1]);
    const store = await storeOf(t);
    let filling = true;
    const saves = (async () => {
      let k = 0;
      // Until the field is ready (or a bound): the saves' own events keep the harness busy.
      while (filling && k < 400) {
        if (k % 10 === 0 && (await stateOf(t, t.fields.n1))?.ready) break;
        const id = ids[(k * 397) % ids.length] as string;
        const row = await store.get(t.typeId, id);
        if (row) {
          const values = { [t.fields.n1]: k % 7 === 0 ? null : 500_000 + k };
          if (k % 11 === 0) {
            await store.remove(t.typeId, id, { expectedVersion: row.version });
          } else {
            await store.update(t.typeId, id, { expectedVersion: row.version, values });
          }
        }
        if (k % 5 === 0) await store.create(t.typeId, { values: { [t.fields.n1]: 600_000 + k } });
        k++;
      }
      return k;
    })();
    try {
      const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
      expect(outcomesOf(ran).at(-1)).toBe('done');
    } finally {
      filling = false;
      delete seams.runMs;
    }
    expect(await saves).toBeGreaterThan(0);
    await expectFilled(t, t.fields.n1);
  }, 120_000);

  describe('in drain mode', () => {
    let scratch: ScratchQueue;
    beforeAll(async () => {
      scratch = await scratchQueue({ retryDelay: 0 });
    }, 30_000);
    afterAll(async () => {
      await scratch?.drop();
    }, 30_000);

    it('runs the same through drainOnce', async () => {
      const t = await make();
      await insertRecords(t, 2_500);
      offset.ms = 61_000;
      seams.runMs = 0;
      const before = runsOf(t.tenantId).length;
      try {
        await flagIndexed(t, [t.fields.n1, t.fields.n2]);
        for (let i = 0; i < 20; i++) {
          const pass = await drainOnce({
            budgetMs: 15_000,
            role: 'client',
            kind: 'worker',
            queues: ['interactive', 'automation', 'bulk', 'pdf'],
            dispatch: true,
            workerIds: [],
            schema: scratch.schema,
            databaseIds: ['main'],
            tenantIds: [t.tenantId],
            superviseIntervalSeconds: 1,
          });
          expect(pass.failed).toBe(0);
          if ((await stateOf(t, t.fields.n2))?.ready && (await stateOf(t, t.fields.n1))?.ready) {
            break;
          }
        }
      } finally {
        delete seams.runMs;
      }
      // Several runs, one page each: the drain ran the continuations it was given at once.
      expect(runsOf(t.tenantId).length - before).toBeGreaterThan(4);
      expect(runsOf(t.tenantId).at(-1)?.fill.done).toBe(true);
      await expectFilled(t, t.fields.n1);
      await expectFilled(t, t.fields.n2);
    }, 120_000);
  });
});
