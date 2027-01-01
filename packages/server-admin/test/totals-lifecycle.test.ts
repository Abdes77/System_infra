// TS9BS12: members and stored rows of stored totals are copies of record data, and end with it
// (docs/design/part-32.md 2.8, 2.9, 2.13, track TS9B). A real restore of a tenant (one capture, tag
// `admin-totals-life`) replaces every stored total in the swap's own transaction, whatever an upkeep
// change or a save does at that moment; the rest needs no restore: a deleted tenant, the export
// archive, a deleted and an erased record, and a publish without the type or a field.
//
// `served` and `wentLive` compare each answer with the live one of the same caller; what the stored
// rows must be is calculated in the test from the records it wrote (`expectedRows`).
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { toSchemaView } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import {
  closeTenantToChanges,
  commitChange,
  getTenantDb,
  type JsonObject,
  OUTBOX_SOURCE,
  purgeTenantData,
  recordEventDone,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, pollUntil, purgeTenant, withConn } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordTypeDef } from '@erp/records';
import {
  lockTotals,
  rebuildRollups,
  setRollupState,
  storedRollups,
  syncBatch,
  syncNeeded,
} from '@erp/records/rollup-maintenance';
import type { RollupDefinition } from '@erp/records/rollup-plan';
import { publishedConfigOf, registerServerJobs, TOTALS_SYNC_JOB } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { tableOf } from '../../records/src/store/get.ts';
import { switchOffRollupsOf } from '../../records/src/store/rollup/switch-off.ts';
import {
  COUNT,
  lines,
  type Query,
  refusalOf,
  served,
  storeOf,
  wentLive,
} from '../../records/test/rollup/store-support.ts';
import {
  ACTOR,
  buildAll,
  buildOnce,
  definition,
  expectedRows,
  faults,
  inChange,
  passOf,
  putRecords,
  record,
  rollupOf,
  rowsOf,
  runPass,
  SOUND,
  startRollup,
  type TestRecord,
  trace,
  underLock,
} from '../../records/test/rollup/support.ts';
import { createExportRunner, liveSource } from '../src/lifecycle/export.ts';
import { createOperation } from '../src/lifecycle/operations.ts';
import { opsStore } from '../src/lifecycle/ops-store.ts';
import { advanceRun, loadRestoreRun, type RestoreRun, requestRun } from '../src/restore/engine.ts';
import {
  type RestoreReplayHook,
  registerRestoreReplay,
  restoreReplays,
  TOTALS_REBUILD,
} from '../src/restore/replay.ts';
import { stubStores } from './lifecycle/delete-support.ts';
import { exportedFile, runExport } from './lifecycle/export-support.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './restore/support.ts';
import { appliedEntries, onTenant } from './restore/swap-support.ts';

const TABLES = [
  'tenant.totals_rollups',
  'tenant.totals_rollup_rows',
  'tenant.totals_rollup_members',
] as const;
const CHECK_JOB = 'totals.check';
const kit = restoreKit('admin-totals-life');
const HOOK_MS = 120_000;
/** A case with a whole dry and real run of a restore, under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;
const CASE_MS = 60_000;

// ---------- the configuration: the same ids in every tenant ----------

const DEAL = newId();
const OTHER = newId();
const F = { region: newId(), status: newId(), due: newId(), amount: newId(), hours: newId() };
const OTHER_STATUS = newId();

const en = (text: string) => ({ en: text });
const recordType = (id: string, key: string) => ({
  id,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: en(key), pluralName: en(key), storage: 'json' },
});
const field = (id: string, typeId: string, key: string, type: string, more: object = {}) => ({
  id,
  kind: 'field',
  key: `x_${key}`,
  rev: 1,
  body: { typeId, type, name: en(key), order: 1, ...more },
});
const choices = { options: ['open', 'won'].map((id) => ({ id, label: en(id) })) };
const OBJECTS = [
  recordType(DEAL, 'x_deal'),
  field(F.region, DEAL, 'region', 'text'),
  field(F.status, DEAL, 'status', 'choice', choices),
  field(F.due, DEAL, 'due', 'date'),
  field(F.amount, DEAL, 'amount', 'money'),
  field(F.hours, DEAL, 'hours', 'number'),
  recordType(OTHER, 'x_other'),
  field(OTHER_STATUS, OTHER, 'state', 'choice', choices),
];

/** Publishes `objects` as the version after `version`; the types it gives. */
async function publish(
  db: TenantDb,
  version: number | null,
  objects: object[],
): Promise<RecordTypeDef[]> {
  await commitVersion(db, ACTOR, {
    source: version === null ? 'provision' : 'upgrade',
    expectedVersion: version,
    pins: [],
    doc: { schemaVersion: 1, objects },
  } as Parameters<typeof commitVersion>[2]);
  return toSchemaView(await publishedConfigOf(db.tenantId)).types;
}

// ---------- tenants, records and rollups ----------

const DEFS = {
  region: { dims: [F.region], measures: [F.amount] },
  day: { dateField: F.due, grain: 'day', dims: [F.status], measures: [F.hours] },
  status: { dims: [F.status], measures: [F.hours] },
} as const satisfies Record<string, Partial<RollupDefinition>>;

const BY_REGION: Query = {
  measures: [{ fn: 'count' }, { fn: 'sum', field: F.amount }],
  groupBy: { field: F.region },
};
const BY_STATUS: Query = {
  measures: [{ fn: 'count' }, { fn: 'sum', field: F.hours }],
  groupBy: { field: F.status },
};
const BY_MONTH: Query = { ...BY_STATUS, groupBy: { field: F.due, period: 'month' } };

const deal = (region: string, i: number): TestRecord =>
  record({
    x_region: region,
    x_status: i % 2 ? 'open' : 'won',
    x_due: `2026-0${(i % 3) + 1}-15`,
    x_amount: { amount: 100 + i, currency: i % 3 ? 'EUR' : 'USD' },
    x_hours: i,
  });
const deals = (region: string, count: number) =>
  Array.from({ length: count }, (_, i) => deal(region, i + 1));

interface World {
  tenantId: string;
  db: TenantDb;
  type: RecordTypeDef;
  records: TestRecord[];
}

/** Gives the tenant the feature `totals.rollups`, or takes it. */
const setKey = (tenantId: string, on: boolean) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, $2::text::jsonb)
       on conflict (tenant_id) do update set features = excluded.features`,
      [tenantId, JSON.stringify({ core: true, 'totals.rollups': on })],
    ),
  );

/** The feature, the configuration and `records` in a tenant. */
async function furnish(tenantId: string, records: TestRecord[]): Promise<World> {
  await setKey(tenantId, true);
  const db = getTenantDb(tenantId);
  const type = (await publish(db, null, OBJECTS)).find((t) => t.id === DEAL);
  if (!type) throw new Error('the type is not published');
  await putRecords(db, type, records);
  return { tenantId, db, type, records };
}

const made: string[] = [];
async function workspace(records: TestRecord[]): Promise<World> {
  const { tenantId } = await createTestTenant();
  made.push(tenantId);
  return furnish(tenantId, records);
}

/** A rollup in `live` over the records as they are. */
async function live(w: World, def: Partial<RollupDefinition>): Promise<string> {
  const id = await startRollup(w.db, definition(w.type, def));
  await buildAll(w.db, id, w.type);
  return id;
}

const stored = (w: World) => w.db.read((tx) => storedRollups(tx));
const active = async (w: World) =>
  (await stored(w)).filter((r) => r.state === 'building' || r.state === 'live');

/** Runs `job` for the tenant, started by an event, and what the tenant has queued besides. */
async function runJob(w: World, job: string): Promise<void> {
  await commitChange(w.db, {
    actor: ACTOR,
    action: 'totalslife.enqueue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(job, {})],
  });
  const ran = await runJobsUntilIdle({ tenantIds: [w.tenantId] });
  expect(ran.filter((r) => r.job === job).map((r) => r.outcome)).toContain('done');
}
const sync = (w: World) => runJob(w, TOTALS_SYNC_JOB);

/** How many rows of each of the three tables hold `text`; without it: how many there are. */
async function rowsWith(tenantId: string, text = ''): Promise<number[]> {
  return onTenant(tenantId, async (q) => {
    const counts: number[] = [];
    for (const table of TABLES) {
      const [row] = await q(
        `select count(*)::int as n from ${table} t
          where t.tenant_id = $1::uuid and position($2 in to_jsonb(t)::text) > 0`,
        [tenantId, text],
      );
      counts.push(Number(row?.n));
    }
    return counts;
  });
}

/** The live rollup with this definition holds what `records` contribute, and nothing else. */
async function expectStored(w: World, def: Partial<RollupDefinition>, records: TestRecord[]) {
  const whole = definition(w.type, def);
  const [rollup, ...more] = (await active(w)).filter((r) => r.defHash === whole.defHash);
  expect(more).toEqual([]);
  expect(rollup?.state).toBe('live');
  const id = String(rollup?.id);
  expect(await rowsOf(w.db, id)).toEqual(expectedRows(w.type, whole, records));
  expect(await faults(w.db, id)).toEqual(SOUND);
  return id;
}

// ---------- the restore ----------

let staff: RestoreStaff;
let at: Date;
let ahead = 0;
/** What the tenants of the restores hold at the restore point. */
const world = {} as Record<'rebuilds' | 'never' | 'waits' | 'holds' | 'off' | 'planned', World>;
const seeded = {} as Record<keyof typeof world, RestoreTestTenant>;

/** Advances a run until it ends, each time as a new worker after the last one stopped. */
async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    ahead += 61_000;
    const offset = ahead;
    const res = await advanceRun(runId, {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: 20_000,
    });
    if (res.done || res.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

/** A dry run and a real run of the tenant, to its restore point; the detail of the swap's entry. */
async function restore(name: keyof typeof world): Promise<JsonObject> {
  const tenant = seeded[name];
  const dry = await requestRun(
    { tenantId: tenant.tenantId, at: at.toISOString(), reason: `totals ${name} restore` },
    staff.actor(),
    { source: kit.source },
  );
  const preview = await runToEnd(dry.runId);
  expect([preview.state, preview.errorCode]).toEqual(['done', null]);
  const { runId } = await requestRun(
    {
      previewRunId: dry.runId,
      confirmSubdomain: tenant.subdomain,
      confirmAccessChanges: true,
      confirmDeleted: true,
    },
    staff.actor(),
    { source: kit.source },
  );
  const run = await runToEnd(runId);
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  const [detail, ...more] = (await appliedEntries(tenant.tenantId, runId)) as JsonObject[];
  expect(more).toEqual([]);
  if (!detail) throw new Error('the swap left no entry');
  expect((detail.replays as string[]).slice(0, 4)).toEqual([
    'records.versions.raise',
    'config.republish',
    'records.imports.stop',
    TOTALS_REBUILD,
  ]);
  return detail;
}

/** What people do after the restore point: one record changed, one deleted, one created. */
async function changeSince(w: World): Promise<void> {
  const store = storeOf(w.db, w.type);
  const [first, second] = w.records as [TestRecord, TestRecord];
  await store.update(DEAL, first.id, {
    expectedVersion: 1,
    values: { [F.region]: 'undone', [F.hours]: 5_000 },
  });
  await store.remove(DEAL, second.id, { expectedVersion: 1 });
  await store.create(DEAL, {
    id: newId(),
    values: { [F.region]: 'undone', [F.status]: 'won', [F.hours]: 7_000 },
  });
}

const pidOf = async (tx: Pick<TenantWriteTx, 'query'>): Promise<number> =>
  Number((await tx.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid);

/** Resolves once another transaction of the tenant's database waits for the one of `pid`. */
const waitedFor = (pid: number) =>
  pollUntil(
    () =>
      withConn('migrator', 'tenant', async (c) => {
        const [row] = await c.query<{ waits: boolean }>(
          `select exists (select 1 from pg_stat_activity a
                           where pg_blocking_pids(a.pid) @> array[$1::int]) as waits`,
          [pid],
        );
        return row?.waits === true;
      }),
    30_000,
  );

/** Resolves once the transaction of `pid` waits for another one. */
const waits = (pid: number) =>
  pollUntil(
    () =>
      withConn('migrator', 'tenant', async (c) => {
        const [row] = await c.query<{ waits: boolean }>(
          'select cardinality(pg_blocking_pids($1::int)) > 0 as waits',
          [pid],
        );
        return row?.waits === true;
      }),
    30_000,
  );

/** A change that has done `work` and commits when `release` is called. */
function heldChange(db: TenantDb, work: (tx: TenantWriteTx) => Promise<unknown>) {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ready = (_pid: number) => {};
  const pid = new Promise<number>((resolve) => {
    ready = resolve;
  });
  const done = inChange(db, async (tx) => {
    await work(tx);
    ready(await pidOf(tx));
    await released;
  });
  return { pid: Promise.race([pid, done.then(() => 0)]), release: () => release(), done };
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.features (key) values ('core'), ('totals.rollups')
       on conflict do nothing`,
    ),
  );
  await kit.cleanUp();
  staff = await restoreStaffOwner();
  const names = ['rebuilds', 'never', 'waits', 'holds', 'off', 'planned'] as const;
  for (const name of names) seeded[name] = await seedRestoreTenant(`tl${name[0]}`);
  await Promise.all(
    names.map(async (name) => {
      world[name] = await furnish(seeded[name].tenantId, [
        ...deals('north', 4),
        ...deals('south', 3),
      ]);
    }),
  );
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);
}, HOOK_MS);

afterAll(async () => {
  await closeJobsHarness();
  await kit.cleanUp();
  for (const id of [...made, ...Object.values(seeded).map((t) => t.tenantId)]) {
    await purgeTenant(id);
  }
  resetJobs();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a restore of the tenant', () => {
  it(
    'restore-rebuilds: every rollup kept up to date is replaced in the swap, the next run builds the new one from the restored records and deletes the old data',
    async () => {
      const w = world.rebuilds;
      const ids = [await live(w, DEFS.region), await live(w, DEFS.day)];
      const building = await startRollup(w.db, definition(w.type, DEFS.status));
      const off = await live(w, { dims: [F.status, F.region] });
      await inChange(w.db, async (tx) => {
        await lockTotals(tx);
        await setRollupState(tx, [off], 'disabled', 'staff');
      });
      await changeSince(w);
      for (const id of ids) await runPass(w.db, id, w.type);
      expect(lines(await served(w.db, w.type, BY_REGION)).map((g) => g[0])).toContain('undone');
      const before = await stored(w);
      const offBefore = before.find((r) => r.id === off);

      const detail = await restore('rebuilds');
      expect(detail.totals).toEqual({ marked: 3 });
      expect(JSON.stringify(detail)).not.toContain('north');

      const after = await stored(w);
      const old = after.filter((r) => ids.includes(r.id));
      expect(old.map((r) => [r.state, r.reason])).toEqual([
        ['disabled', 'restore'],
        ['disabled', 'restore'],
      ]);
      // The one that had not begun held nothing, so its old row is gone at once.
      expect(after.some((r) => r.id === building)).toBe(false);
      expect(after.find((r) => r.id === off)).toEqual(offBefore);
      const fresh = after.filter((r) => !before.some((b) => b.id === r.id));
      expect(fresh.map((r) => [r.state, r.source, r.memberCount])).toEqual(
        Array.from({ length: 3 }, () => ['building', 'plan', 0]),
      );
      const shape = (r: RollupDefinition) => [r.dateField, r.grain, r.dims, r.measures];
      expect(fresh.map(shape).sort()).toEqual(
        before
          .filter((r) => r.id !== off)
          .map(shape)
          .sort(),
      );

      await sync(w);
      for (const def of Object.values(DEFS)) await expectStored(w, def, w.records);
      for (const query of [BY_REGION, BY_STATUS, BY_MONTH, COUNT]) {
        await served(w.db, w.type, query);
      }
      expect(await rowsWith(w.tenantId, 'undone')).toEqual([0, 0, 0]);
      for (const id of [...ids, off]) expect(await rowsOf(w.db, id)).toEqual([]);
    },
    RUN_CASE_MS,
  );

  it(
    'restore-never-stale: right after the swap, before any job and with nothing pending, the answer is live and of the restored records; without the feature the daily check deletes the old data',
    async () => {
      const w = world.never;
      const id = await live(w, DEFS.region);
      const atThePoint = lines(await served(w.db, w.type, BY_REGION));
      await changeSince(w);
      // The horizon is the whole database's: another test's open transaction holds it back.
      const isIdle = async () => {
        await runPass(w.db, id, w.type);
        const old = await rollupOf(w.db, id);
        return !(await w.db.read((tx) => syncNeeded(tx, old)));
      };
      await pollUntil(isIdle, 60_000);
      const old = await rollupOf(w.db, id);
      expect(lines(await served(w.db, w.type, BY_REGION))).not.toEqual(atThePoint);

      expect((await restore('never')).totals).toEqual({ marked: 1 });
      // The change log says nothing about the restored rows: the old rollup, still full of the
      // undone time, would be believed.
      expect(await w.db.read((tx) => syncNeeded(tx, old))).toBe(false);
      expect((await rowsWith(w.tenantId, 'undone')).slice(1)).toEqual([1, 2]);
      expect(lines(await wentLive(w.db, w.type, BY_REGION))).toEqual(atThePoint);
      expect(lines(await wentLive(w.db, w.type, BY_REGION, {}, { fresh: true }))).toEqual(
        atThePoint,
      );

      await setKey(w.tenantId, false);
      await runJob(w, CHECK_JOB);
      expect(await active(w)).toEqual([]);
      expect((await rowsWith(w.tenantId)).slice(1)).toEqual([0, 0]);
    },
    RUN_CASE_MS,
  );

  it(
    'restore-loop-race: upkeep that waits for the lock during the swap finds its rollup switched off and writes nothing',
    async () => {
      const w = world.waits;
      const id = await live(w, DEFS.region);
      const unbuilt = await live(w, DEFS.status);
      await inChange(w.db, (tx) =>
        // As if only its last batch were missing.
        tx.query(
          `update tenant.totals_rollups set state = 'building' where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, unbuilt],
        ),
      );
      await changeSince(w);
      // The pass begins before the swap: its change and the undone change are of one time.
      const pass = await passOf(w.db);
      let upkeep: Promise<PromiseSettledResult<unknown>[]> | undefined;
      const hook: RestoreReplayHook = {
        name: 'test.totals.waits',
        run: async (tx, ctx) => {
          if (ctx.tenantId !== w.tenantId) return;
          const change = underLock(w.db, id, (own, r) => syncBatch(own, r, w.type, pass, null));
          upkeep = Promise.allSettled([change]);
          await waitedFor(await pidOf(tx));
        },
      };
      const offHook = registerRestoreReplay(hook);
      try {
        expect((await restore('waits')).totals).toEqual({ marked: 2 });
      } finally {
        offHook();
      }
      expect(await upkeep).toEqual([{ status: 'fulfilled', value: { applied: 0, next: null } }]);
      await expect(buildOnce(w.db, unbuilt, w.type)).rejects.toMatchObject({ name: 'TotalsBusy' });
      expect(await rowsWith(w.tenantId, 'undone')).toEqual([0, 0, 0]);
      for (const r of await active(w)) expect(await rowsOf(w.db, r.id)).toEqual([]);

      await sync(w);
      await expectStored(w, DEFS.region, w.records);
      await expectStored(w, DEFS.status, w.records);
      expect(await rowsWith(w.tenantId, 'undone')).toEqual([0, 0, 0]);
      await served(w.db, w.type, BY_REGION);
    },
    RUN_CASE_MS,
  );

  it(
    'restore-loop-race: the swap waits for upkeep that holds the lock, and replaces what it wrote',
    async () => {
      const w = world.holds;
      const id = await live(w, DEFS.region);
      await changeSince(w);
      const pass = await passOf(w.db);
      const upkeep = heldChange(w.db, async (tx) => {
        await lockTotals(tx);
        const [r] = await storedRollups(tx, { ids: [id] });
        if (r) await syncBatch(tx, r, w.type, pass, null);
      });
      const restored = restore('holds');
      try {
        await Promise.race([waitedFor(await upkeep.pid), restored]);
      } finally {
        upkeep.release();
      }
      await upkeep.done;
      expect((await restored).totals).toEqual({ marked: 1 });
      // It committed what it had computed from the undone records, into the rollup that is off.
      expect((await rowsWith(w.tenantId, 'undone')).slice(1)).toEqual([1, 2]);
      expect(await rollupOf(w.db, id)).toMatchObject({ state: 'disabled', reason: 'restore' });
      for (const r of await active(w)) expect(await rowsOf(w.db, r.id)).toEqual([]);
      await wentLive(w.db, w.type, BY_REGION);

      await sync(w);
      await expectStored(w, DEFS.region, w.records);
      expect(await rowsWith(w.tenantId, 'undone')).toEqual([0, 0, 0]);
    },
    RUN_CASE_MS,
  );

  it(
    'restore-loop-race: a save that switches the only rollup off at that moment does not stop the restore',
    async () => {
      const w = world.off;
      const id = await live(w, DEFS.region);
      await changeSince(w);
      const save = heldChange(w.db, (tx) => switchOffRollupsOf(tx, DEAL, [F.amount]));
      const restored = restore('off');
      try {
        await Promise.race([waitedFor(await save.pid), restored]);
      } finally {
        save.release();
      }
      await save.done;
      expect((await restored).totals).toEqual({ marked: 0 });
      expect((await stored(w)).map((r) => [r.id, r.state, r.reason])).toEqual([
        [id, 'disabled', 'config'],
      ]);
      await wentLive(w.db, w.type, BY_REGION);
    },
    RUN_CASE_MS,
  );

  it(
    'restore-loop-race: a job that holds its own event while it waits for the lock, as totals.plan does after a publish, and the swap both end',
    async () => {
      const w = world.planned;
      const id = await live(w, DEFS.region);
      await changeSince(w);
      const event = await w.db.read(async (tx) => {
        const [row] = await tx.query<{ id: string }>(
          `select o.id::text as id from ${OUTBOX_SOURCE} o
            where o.tenant_id = $1::uuid and o.processed_at is null and o.created_at > $2::timestamptz
            order by o.id limit 1`,
          [tx.tenantId, at.toISOString()],
        );
        return String(row?.id);
      });
      const upkeep = heldChange(w.db, (tx) => lockTotals(tx));
      let restored: ReturnType<typeof restore> | undefined;
      let planned: Promise<void> | undefined;
      let late: Promise<unknown> | undefined;
      try {
        await upkeep.pid;
        // The job begins before the swap: one that begins later waits for the swap before it holds
        // anything (the swap has the tenant's records lock, docs/DECISIONS.md KR3-6). The runner of the jobs locks the event of a run before the run's change does anything.
        let ready = (_pid: number) => {};
        const pid = new Promise<number>((resolve) => {
          ready = resolve;
        });
        planned = inChange(w.db, async (tx) => {
          await recordEventDone(tx, event, 'totals.plan', ['totals.plan', 'test.other']);
          ready(await pidOf(tx));
          await lockTotals(tx);
        }).then(() => {});
        planned.catch(() => {});
        await Promise.race([pid.then(waits), planned]);
        restored = restore('planned');
        restored.catch(() => {});
        // The swap waits for the job too, and one begun now for the swap.
        await Promise.race([pid.then(waitedFor), restored]);
        late = inChange(w.db, (tx) => lockTotals(tx));
        late.catch(() => {});
      } finally {
        upkeep.release();
      }
      await upkeep.done;
      const [plan, swap, after] = await Promise.allSettled([planned, restored, late]);
      expect(plan).toMatchObject({ status: 'fulfilled' });
      expect(after).toMatchObject({ status: 'fulfilled' });
      expect(swap).toMatchObject({ status: 'fulfilled', value: { totals: { marked: 1 } } });
      expect(await rollupOf(w.db, id)).toMatchObject({ state: 'disabled', reason: 'restore' });
      expect(await active(w)).toHaveLength(1);
      await wentLive(w.db, w.type, BY_REGION);
    },
    RUN_CASE_MS,
  );

  it('the step’s name cannot be registered by another part', () => {
    // The step is none of the registered hooks, and its name is refused all the same.
    expect(restoreReplays().map((h) => h.name)).toEqual(['intake.stop', 'knowledge.audience']);
    expect(() => registerRestoreReplay({ name: TOTALS_REBUILD, run: async () => {} })).toThrow(
      'already registered',
    );
  });
});

describe('a deleted tenant and its export', () => {
  it(
    'tenant-deleted: no row of the three tables is left for the tenant, and another tenant’s stay as they were',
    async () => {
      const [gone, stays] = [
        await workspace(deals('north', 5)),
        await workspace(deals('north', 5)),
      ];
      await live(gone, DEFS.region);
      const id = await live(stays, DEFS.region);
      const counts = await rowsWith(gone.tenantId);
      expect(counts).toEqual([1, 1, 5]);
      const before = await trace(stays.db, id);

      await closeTenantToChanges(gone.tenantId);
      await purgeTenantData(gone.tenantId);
      expect(await rowsWith(gone.tenantId)).toEqual([0, 0, 0]);
      expect(await rowsWith(stays.tenantId)).toEqual(counts);
      expect(await trace(stays.db, id)).toEqual(before);
    },
    CASE_MS,
  );

  it(
    'export-without: the archive holds the records and the definitions, no member and no stored row',
    async () => {
      const w = await workspace(deals('exportmarker', 4));
      const id = await live(w, DEFS.region);
      expect((await rowsWith(w.tenantId, 'exportmarker')).slice(1)).toEqual([1, 4]);
      stubStores();
      let archive: Buffer;
      try {
        const start = new Date();
        const { id: operation } = await createOperation(w.tenantId, 'export', { notBefore: start });
        const runner = createExportRunner({ source: liveSource });
        expect((await runExport(operation, { runner, start })).state).toBe('done');
        const store = opsStore();
        if (!store) throw new Error('no ops store');
        archive = await exportedFile(operation, store);
      } finally {
        vi.unstubAllEnvs();
      }
      const entries = execFileSync('tar', ['-tz'], { input: archive, encoding: 'utf8' })
        .split('\n')
        .filter((name) => name.includes('totals_rollup'));
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatch(/^tenant\/totals_rollups\/\d+\.jsonl$/);
      const text = gunzipSync(archive).toString('utf8');
      expect(text).toContain('exportmarker');
      expect(text).toContain(id);
      // Every member and stored row names its rollup in this column, which no other table has.
      expect(text).not.toContain('"rollup_id"');
    },
    CASE_MS,
  );
});

describe('a record that ends', () => {
  it(
    'record-deleted: after the next pass a deleted record is no member and its values stand in no stored row',
    async () => {
      const last = deal('deletedmarker', 9);
      const w = await workspace([...deals('north', 4), last]);
      const id = await live(w, DEFS.region);
      expect(await rowsWith(w.tenantId, 'deletedmarker')).toEqual([0, 1, 1]);
      await storeOf(w.db, w.type).remove(DEAL, last.id, { expectedVersion: 1 });
      await sync(w);
      expect(await rowsWith(w.tenantId, 'deletedmarker')).toEqual([0, 0, 0]);
      expect(await rowsWith(w.tenantId, last.id)).toEqual([0, 0, 0]);
      expect(await expectStored(w, DEFS.region, w.records.slice(0, -1))).toBe(id);
      expect(lines(await served(w.db, w.type, BY_REGION))).toHaveLength(1);
    },
    CASE_MS,
  );

  it(
    'record-erased: a value changed in place, without version or change-log row, is in none of the tables after rebuildRollups(…, erasure) and the next run',
    async () => {
      const last = deal('erasedmarker', 9);
      const w = await workspace([...deals('north', 4), last]);
      const id = await live(w, DEFS.region);
      await inChange(w.db, (tx) =>
        tx.query(
          `update ${tableOf(w.type)} set data = data - $3::text
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, last.id, F.region],
        ),
      );
      const { x_region: _erased, ...left } = last.values;
      const erased = [...w.records.slice(0, -1), { ...last, values: left }];
      // Upkeep cannot see such a change: that is why the erasure must say so.
      await sync(w);
      expect(await rowsWith(w.tenantId, 'erasedmarker')).toEqual([0, 1, 1]);

      const done = await inChange(w.db, async (tx) => {
        await lockTotals(tx);
        const of = await storedRollups(tx, { typeId: DEAL, states: ['building', 'live'] });
        return rebuildRollups(
          tx,
          of.map((r) => r.id),
          'erasure',
        );
      });
      expect(done).toEqual({ disabled: 1, inserted: 1 });
      expect(await rollupOf(w.db, id)).toMatchObject({ state: 'disabled', reason: 'erasure' });
      await wentLive(w.db, w.type, BY_REGION);
      await sync(w);
      expect(await rowsWith(w.tenantId, 'erasedmarker')).toEqual([0, 0, 0]);
      await expectStored(w, DEFS.region, erased);
      await served(w.db, w.type, BY_REGION);
    },
    CASE_MS,
  );
});

describe('a publish that removes what a rollup is of', () => {
  it(
    'type-removed: without a field of the rollup no answer uses it, no replacement is made and its data is deleted; another rollup goes on',
    async () => {
      const w = await workspace(deals('fieldmarker', 5));
      const id = await live(w, DEFS.region);
      const types = await publish(
        w.db,
        1,
        OBJECTS.filter((o) => o.id !== F.region),
      );
      const now = types.find((t) => t.id === DEAL) as RecordTypeDef;
      // The count alone needs no removed field, and the rollup is still `live`.
      expect((await rollupOf(w.db, id)).state).toBe('live');
      await wentLive(w.db, now, COUNT);
      const other = await live({ ...w, type: now }, DEFS.status);

      await sync(w);
      expect((await active(w)).map((r) => r.id)).toEqual([other]);
      expect(await rowsWith(w.tenantId, 'fieldmarker')).toEqual([0, 0, 0]);
      expect(await rowsWith(w.tenantId, F.amount)).toEqual([1, 0, 0]);
      await served(w.db, now, COUNT);
    },
    CASE_MS,
  );

  it(
    'type-removed: without the type its totals are refused, no replacement is made and nothing of its records is left',
    async () => {
      const w = await workspace(deals('typemarker', 5));
      const ids = [await live(w, DEFS.region), await live(w, DEFS.day)].sort();
      const types = await publish(w.db, 1, OBJECTS.slice(-2));
      expect(types.map((t) => t.id)).toEqual([OTHER]);
      const store = storeOf(w.db, types[0] as RecordTypeDef, { rollups: true });
      const before = await refusalOf(() => store.totals({ typeId: DEAL, ...COUNT }));
      expect(before).not.toBe('no error was thrown');

      await sync(w);
      expect((await stored(w)).map((r) => [r.id, r.state, r.reason])).toEqual(
        ids.map((id) => [id, 'disabled', 'config']),
      );
      expect((await rowsWith(w.tenantId)).slice(1)).toEqual([0, 0]);
      expect(await refusalOf(() => store.totals({ typeId: DEAL, ...COUNT }))).toEqual(before);
    },
    CASE_MS,
  );
});
