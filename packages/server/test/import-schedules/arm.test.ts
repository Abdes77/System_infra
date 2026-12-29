// The durable timer of scheduled imports (T09FS07b, docs/design/part-09.md 2.43, 4.6): each firing
// time over the changes of clocks, one pending job however often a schedule is changed, and changes
// that meet a running firing. A firing (the job is T09FS08's) is played by a transaction that takes
// its locks as `ctx.commit` does: its event, then the row, then the next job. Nothing is called.
import {
  type Actor,
  commitChange,
  getTenantDb,
  OUTBOX_SOURCE,
  outboxRow,
  settleOutboxRows,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { buildAccessPolicy, type RoleDef } from '@erp/permissions';
import { effectivePolicy, type SchemaView } from '@erp/records/model';
import { nextRunAt } from '@erp/workflow';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createConnection } from '../../src/connectors/index.ts';
import {
  armSchedule,
  IMPORT_SCHEDULES_FIRE_JOB,
  lockSchedule,
} from '../../src/import-schedules/arm.ts';
import type { ImportSchedule } from '../../src/import-schedules/definition.ts';
import {
  lockScheduleRow,
  readSchedule,
  type ScheduledDefinition,
} from '../../src/import-schedules/row.ts';
import {
  createSchedule,
  ImportScheduleConflictError,
  pauseSchedule,
  removeSchedule,
  resumeSchedule,
  type ScheduleCaller,
  updateSchedule,
} from '../../src/import-schedules/store.ts';
import { seedTenant } from '../../src/testing.ts';
import { clockNow, setClock } from '../../src/workflows/clock.ts';
import { HOST, type OutsideServer, startServer, tag } from '../datasources/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const THING = newId();
const CODE = newId();
const schema: SchemaView = {
  types: [
    {
      id: THING,
      key: 'x_thing',
      storage: 'json',
      fields: [{ id: CODE, key: 'x_code', type: 'text' }],
    },
  ],
};
const yes = { allow: true };
const role = {
  id: newId(),
  grants: {},
  rules: { [THING]: { read: yes, create: yes, update: yes } },
} as unknown as RoleDef;

let out: OutsideServer;
let db: TenantDb;
let caller: ScheduleCaller;
let connectionId: string;

const DAILY: ImportSchedule = { every: 'day', hour: 2, minute: 30, timeZone: 'Europe/Stockholm' };
const definition = (over: Partial<ScheduledDefinition> = {}): ScheduledDefinition => ({
  name: 'Nightly',
  connectionId,
  operation: 'request',
  input: { method: 'GET', path: '/items' },
  rows: { format: 'json', pointer: '/items' },
  mapping: [{ from: '/code', fieldId: CODE }],
  typeId: THING,
  schedule: DAILY,
  ...over,
});

beforeAll(async () => {
  out = await startServer();
  const owner = `owner${tag()}@example.test`;
  const tenant = await seedTenant({
    subdomain: `arm${tag()}`,
    plan: `plan${tag()}`,
    users: [owner],
  });
  db = getTenantDb(tenant.tenantId);
  const userId = tenant.users[owner] as string;
  const actor: Actor = { userId, staffId: null, requestId: `req-${tag()}` };
  caller = {
    db,
    actor,
    user: { id: userId },
    limits: { 'imports.schedules': 100 },
    schema,
    policy: effectivePolicy(buildAccessPolicy([role], { id: userId }), schema),
    features: ['records.csv', 'connectors.http'],
  };
  connectionId = newId();
  await createConnection(
    db,
    actor,
    {
      id: connectionId,
      key: `c_${tag()}`,
      name: 'Outside',
      connector: 'http',
      settings: { baseUrl: `https://${HOST}/v1`, auth: 'bearer' },
      secrets: { token: `tok-${tag()}` },
    },
    { features: caller.features },
  );
}, 60_000);
afterEach(() => setClock(null));
afterAll(async () => {
  expect(out.requests).toHaveLength(0);
  await out?.close();
});

const at = (iso: string) => setClock(() => new Date(iso));

/** One write transaction of the product's role with its audit row and event. */
const inWrite = <T>(fn: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor: caller.actor,
    action: 'test.firing',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'test.firing', payload: {} }],
  });

interface Pending {
  id: string;
  payload: { scheduleId: string; at: string };
  available: string;
}
/** The firings of a schedule not done yet. */
const pending = (scheduleId: string): Promise<Pending[]> =>
  db.read(async (tx) => {
    const rows = await tx.query<{
      id: string;
      payload: Pending['payload'];
      available_at: Date | string;
    }>(
      `select o.id::text as id, o.payload, o.available_at from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic = $2 and o.payload->>'scheduleId' = $3
          and o.processed_at is null`,
      [tx.tenantId, `job.${IMPORT_SCHEDULES_FIRE_JOB}`, scheduleId],
    );
    return rows.map((r) => ({
      id: r.id,
      payload: r.payload,
      available: new Date(r.available_at).toISOString(),
    }));
  });

/** The one pending firing is the one the row waits for. */
async function expectArmed(id: string): Promise<{ nextAt: string; outboxId: string }> {
  const row = await readSchedule(db, id);
  const nextAt = row?.nextAt?.toISOString() as string;
  expect(await pending(id)).toEqual([
    { id: row?.outboxId, payload: { scheduleId: id, at: nextAt }, available: nextAt },
  ]);
  return { nextAt, outboxId: row?.outboxId as string };
}

describe('the times', () => {
  /** Arms the schedule `n` times, each from the time of the firing before; the times. */
  async function walk(schedule: ImportSchedule, from: string, n: number): Promise<string[]> {
    at(from);
    const id = newId();
    await createSchedule(caller, { ...definition({ schedule }), id });
    const times: string[] = [];
    let before = new Date(from);
    for (;;) {
      const { nextAt } = await expectArmed(id);
      expect(nextAt).toBe(nextRunAt({ kind: 'schedule', ...schedule }, before).toISOString());
      times.push(nextAt);
      if (times.length === n) return times;
      before = new Date(nextAt);
      at(nextAt);
      await inWrite(async (tx) => {
        const row = await lockSchedule(tx, id);
        if (!row) throw new Error('no schedule');
        await armSchedule(tx, row, clockNow());
      });
    }
  }

  it('F7b-11 daily 02:30 in Stockholm over both changes of clocks of 2027', async () => {
    // 28 March has no 02:30: it fires as the clocks go from 02:00 to 03:00.
    expect(await walk(DAILY, '2027-03-26T12:00:00.000Z', 3)).toEqual([
      '2027-03-27T01:30:00.000Z',
      '2027-03-28T01:00:00.000Z',
      '2027-03-29T00:30:00.000Z',
    ]);
    // 31 October has it twice: it fires at the first.
    expect(await walk(DAILY, '2027-10-29T12:00:00.000Z', 3)).toEqual([
      '2027-10-30T00:30:00.000Z',
      '2027-10-31T00:30:00.000Z',
      '2027-11-01T01:30:00.000Z',
    ]);
  });

  it('F7b-11 hourly in Stockholm over both changes of clocks of 2027', async () => {
    const hourly: ImportSchedule = { every: 'hour', minute: 15, timeZone: 'Europe/Stockholm' };
    const everyHour = (first: string) =>
      Array.from({ length: 5 }, (_, i) =>
        new Date(new Date(first).getTime() + i * 3_600_000).toISOString(),
      );
    expect(await walk(hourly, '2027-03-27T23:00:00.000Z', 5)).toEqual(
      everyHour('2027-03-27T23:15:00.000Z'),
    );
    expect(await walk(hourly, '2027-10-30T23:00:00.000Z', 5)).toEqual(
      everyHour('2027-10-30T23:15:00.000Z'),
    );
  });
});

describe('the one job', () => {
  it('F7b-12 twenty changes in a row leave exactly one pending job', async () => {
    const id = newId();
    let { version } = await createSchedule(caller, { ...definition(), id });
    const jobs = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      if (i % 5 === 3) {
        ({ version } = await pauseSchedule(caller, id));
        expect(await pending(id)).toEqual([]);
      } else if (i % 5 === 4) {
        ({ version } = await resumeSchedule(caller, { id, expectedVersion: version }));
      } else {
        const schedule: ImportSchedule = { ...DAILY, minute: i };
        const changed = { ...definition({ schedule }), id, expectedVersion: version };
        ({ version } = await updateSchedule(caller, changed));
      }
      if (i % 5 !== 3) jobs.add((await expectArmed(id)).outboxId);
    }
    expect(version).toBe(21);
    // Each change that arms made a job of its own.
    expect(jobs.size).toBe(16);
  });

  it('F7b-12 twenty changes at once: refused or done, and one pending job at the end', async () => {
    const id = newId();
    await createSchedule(caller, { ...definition(), id });
    let done = 0;
    const change = async (minute: number) => {
      for (;;) {
        const row = await readSchedule(db, id);
        if (!row) throw new Error('no schedule');
        try {
          await updateSchedule(caller, {
            ...definition({ schedule: { ...DAILY, minute } }),
            id,
            expectedVersion: row.version,
          });
          done += 1;
          return;
        } catch (error) {
          if (!(error instanceof ImportScheduleConflictError)) throw error;
          expect(error.reason).toBe('version');
        }
      }
    };
    await Promise.all(Array.from({ length: 20 }, (_, i) => change(i)));
    expect(done).toBe(20);
    expect((await readSchedule(db, id))?.version).toBe(21);
    await expectArmed(id);
  }, 60_000);
});

describe('a change that meets a firing', () => {
  /** A promise and the function that ends it. */
  function gate(): { open: () => void; passed: Promise<void> } {
    let open!: () => void;
    const passed = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { open, passed };
  }

  /**
   * A firing of job `event` in its commit: it holds the event, waits for `go`, then locks the row,
   * queues `next` (or the time the schedule asks for) and records its event done.
   */
  async function firing(id: string, event: string, next?: string) {
    const holds = gate();
    const go = gate();
    let pid = 0;
    const ended = inWrite(async (tx) => {
      const [backend] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      pid = Number(backend?.pid);
      expect(await outboxRow(tx, event, { lock: true })).not.toBeNull();
      holds.open();
      await go.passed;
      const row = await lockScheduleRow(tx, id);
      if (row && next === undefined) await armSchedule(tx, row, clockNow());
      if (row && next !== undefined) {
        await tx.query(
          `update tenant.import_schedules set outbox_id = $3::uuid
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id, next],
        );
      }
      await settleOutboxRows(tx, [event]);
    });
    await Promise.race([holds.passed, ended]);
    return { pid, go: go.open, ended };
  }

  /** Waits until another backend waits for a lock `pid` holds. */
  async function blockedBy(pid: number): Promise<void> {
    await withConn('migrator', 'tenant', async (c) => {
      const until = Date.now() + 5_000;
      while (Date.now() < until) {
        const rows = await c.query(
          'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
          [pid],
        );
        if (rows.length > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error('nobody waits for the firing');
    });
  }

  const changes = {
    remove: (id: string) => removeSchedule(caller, id),
    update: async (id: string) => {
      await updateSchedule(caller, {
        ...definition({ schedule: { ...DAILY, hour: 4 } }),
        id,
        expectedVersion: 1,
      });
    },
  };
  /** After the change: no job of a schedule that is gone, one of the schedule that was changed. */
  async function expectNoOrphan(verb: keyof typeof changes, id: string): Promise<void> {
    if (verb === 'remove') {
      expect(await readSchedule(db, id)).toBeNull();
      expect(await pending(id)).toEqual([]);
      return;
    }
    await expectArmed(id);
    expect((await readSchedule(db, id))?.schedule.hour).toBe(4);
  }

  for (const verb of ['remove', 'update'] as const) {
    it(`F7b-13 ${verb} while a firing runs: no deadlock, no orphan job`, async () => {
      const id = newId();
      await createSchedule(caller, { ...definition(), id });
      const { outboxId } = await expectArmed(id);
      const run = await firing(id, outboxId);
      const changed = changes[verb](id);
      await blockedBy(run.pid);
      run.go();
      await Promise.all([run.ended, changed]);
      await expectNoOrphan(verb, id);
    });

    it(`F7b-13 ${verb} while a firing runs and the next one starts: no deadlock either`, async () => {
      const id = newId();
      await createSchedule(caller, { ...definition(), id });
      const { outboxId } = await expectArmed(id);
      const soon = new Date(Date.now() + 86_400_000);
      const second = await inWrite((tx) =>
        enqueueJob(
          tx,
          IMPORT_SCHEDULES_FIRE_JOB,
          { scheduleId: id, at: soon.toISOString() },
          { runAt: soon },
        ),
      );
      // The second firing holds its event before the change can ask for it, and wants the row then.
      const late = await firing(id, second);
      const run = await firing(id, outboxId, second);
      const changed = changes[verb](id);
      await blockedBy(run.pid);
      run.go();
      await run.ended;
      await blockedBy(late.pid);
      late.go();
      await Promise.all([late.ended, changed]);
      await expectNoOrphan(verb, id);
    });
  }
});
