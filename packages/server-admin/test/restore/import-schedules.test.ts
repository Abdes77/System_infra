// A tenant restore and the scheduled imports of the restore point (T09FS09, attack A10; docs/design/
// part-09.md 2.43, part-38 2.11). `tenant.import_schedules` is restored, the outbox is kept and the
// jobs written after the point are set aside, so an active schedule can come back naming a job that is
// done: nothing would ever fire it. The restore publishes the configuration again, and the job
// `import_schedules.arm`, which that event starts, arms it once, from now and not for a time that is
// past. A schedule whose job was queued before the point keeps it, a paused one stays paused, one made
// after the point is gone, and another tenant's is never seen. One capture (tag
// `admin-restore-schedules`), one dry run and one real run of A, then the worker's turn.
import { commitVersion } from '@erp/config/server';
import { commitChange, getTenantDb, OUTBOX_SOURCE, TENANT_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  armSchedule,
  IMPORT_SCHEDULES_FIRE_JOB,
} from '../../../server/src/import-schedules/arm.ts';
import {
  IMPORT_SCHEDULES_ARM_JOB,
  registerImportSchedulesArmJob,
} from '../../../server/src/jobs/import-schedules-arm.ts';
import { registerImportSchedulesFireJob } from '../../../server/src/jobs/import-schedules-fire.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { onTenant } from './swap-support.ts';

const kit = restoreKit('admin-restore-schedules');
const HOOK_MS = 120_000;
const RUN_CASE_MS = 120_000;
const REASON = `schedules-restore-${newId().slice(-10)} restore`;
/** Twelve hours from now: at a fixed time a run that crosses it finds the firings due and run. */
const HOUR = (new Date().getUTCHours() + 12) % 24;
const DAILY = { every: 'day', hour: HOUR, minute: 30, timeZone: 'UTC' } as const;

let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let at: Date;

const S = {
  /** Active at the point, its job written after it: set aside. */
  lost: newId(),
  /** Active at the point, its job written before it: still queued. */
  kept: newId(),
  /** Paused at the point, active since. */
  paused: newId(),
  /** Made after the point. */
  later: newId(),
  ofB: newId(),
};

let ahead = 0;
const engine = (): AdvanceOptions => {
  ahead += 61_000;
  const offset = ahead;
  return {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs: 20_000,
  };
};
async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine());
    if (res.done || res.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

const actor = { userId: null, staffId: null, requestId: 'schedules-restore' };

/** Arms a schedule as the product does, in one change; the id of its job. */
const arm = (tenant: RestoreTestTenant, id: string): Promise<string> =>
  commitChange(getTenantDb(tenant.tenantId), {
    actor,
    action: 'test.arm',
    object: { kind: 'import_schedule', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => (await armSchedule(tx, { id, schedule: DAILY }, new Date())).outboxId,
    audit: () => ({}),
    events: () => [{ topic: 'test.arm', payload: {} }],
  });

async function addSchedule(
  tenant: RestoreTestTenant,
  id: string,
  status: 'active' | 'paused' = 'active',
): Promise<void> {
  await onTenant(tenant.tenantId, (q) =>
    q(
      `insert into tenant.import_schedules (tenant_id, id, name, connection_id, connection_pin,
         operation, input, rows, mapping, type_id, schedule, owner_user_id, status)
       values ($1::uuid, $2::uuid, 'Nightly', $3::uuid, '1:x', 'request',
         '{"method":"GET","path":"/items"}', '{"format":"json","pointer":"/items"}',
         jsonb_build_array(jsonb_build_object('from', '/name', 'fieldId', $4::text)), $5::uuid,
         $6::jsonb, $7::uuid, $8)`,
      [
        tenant.tenantId,
        id,
        newId(),
        newId(),
        newId(),
        JSON.stringify(DAILY),
        tenant.ownerId,
        status,
      ],
    ),
  );
  if (status === 'active') await arm(tenant, id);
}

interface ScheduleState {
  id: string;
  status: string;
  version: number;
  nextAt: string | null;
  lastCode: string | null;
  outboxId: string | null;
  /** The firings of the schedule that are still queued, by the id of their event. */
  live: { id: string; at: string }[];
}
/** The tenant's schedules by id, each with its queued firings. */
async function schedulesOf(tenant: RestoreTestTenant): Promise<Map<string, ScheduleState>> {
  const rows = await onTenant(tenant.tenantId, (q) =>
    q(
      `select s.id::text as id, s.status, s.version, s.last_code as "lastCode",
              s.outbox_id::text as "outboxId",
              to_char(s.next_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "nextAt",
              (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'at', o.payload->>'at')
                                         order by o.id), '[]'::jsonb)
                 from ${OUTBOX_SOURCE} o
                where o.tenant_id = s.tenant_id and o.topic = $2
                  and o.payload->>'scheduleId' = s.id::text and o.processed_at is null) as live
         from tenant.import_schedules s where s.tenant_id = $1::uuid`,
      [tenant.tenantId, `job.${IMPORT_SCHEDULES_FIRE_JOB}`],
    ),
  );
  return new Map(rows.map((r) => [String(r.id), r as unknown as ScheduleState]));
}

let atPoint: Map<string, ScheduleState>;
let bBefore: Map<string, ScheduleState>;

beforeAll(async () => {
  await kit.cleanUp();
  resetJobs();
  registerImportSchedulesFireJob();
  registerImportSchedulesArmJob();
  [staff, a, b] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('sa'),
    seedRestoreTenant('sb'),
  ]);
  await commitVersion(getTenantDb(a.tenantId), actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: [] },
    storage: 2,
  });
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await addSchedule(a, S.lost);
  await addSchedule(a, S.kept);
  await addSchedule(a, S.paused, 'paused');
  await addSchedule(b, S.ofB);
  // The events of the other schedules are written now, which is after the point; this one's before.
  const { outboxId } = (await schedulesOf(a)).get(S.kept) as ScheduleState;
  const moved = await onTenant(a.tenantId, (q) =>
    q(
      `update tenant.outbox set created_at = $3::timestamptz
        where tenant_id = $1::uuid and id = $2::uuid returning id`,
      [a.tenantId, outboxId, new Date(takenAt.getTime() - 60_000).toISOString()],
    ),
  );
  expect(moved).toHaveLength(1);
  atPoint = await schedulesOf(a);
  await kit.capture(takenAt);
  // After the point: the paused one is made active, and another schedule is added.
  await onTenant(a.tenantId, (q) =>
    q(
      `update tenant.import_schedules set status = 'active', version = version + 1
        where tenant_id = $1::uuid and id = $2::uuid`,
      [a.tenantId, S.paused],
    ),
  );
  await arm(a, S.paused);
  await addSchedule(a, S.later);
  bBefore = await schedulesOf(b);
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    const ids = [a.tenantId, b.tenantId];
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a tenant restore and its scheduled imports', () => {
  it(
    'A10 an active schedule whose job is gone is armed once by the published configuration, no other is touched',
    async () => {
      expect(TENANT_TABLES.import_schedules?.restore).toBe('restore');
      expect([...atPoint.values()].map((s) => [s.id, s.status, s.live.length]).sort()).toEqual(
        [
          [S.lost, 'active', 1],
          [S.kept, 'active', 1],
          [S.paused, 'paused', 0],
        ].sort(),
      );
      const dry = await requestRun(
        { tenantId: a.tenantId, at: at.toISOString(), reason: REASON },
        staff.actor(),
        { source: kit.source },
      );
      const preview = await runToEnd(dry.runId);
      expect([preview.state, preview.errorCode]).toEqual(['done', null]);
      const { runId } = await requestRun(
        { previewRunId: dry.runId, confirmSubdomain: a.subdomain, confirmAccessChanges: true },
        staff.actor(),
        { source: kit.source },
      );
      const run = await runToEnd(runId);
      expect([run.state, run.errorCode]).toEqual(['done', null]);

      // The rows of the point are back as they were; the job of the first is set aside.
      const restored = await schedulesOf(a);
      expect([...restored.keys()].sort()).toEqual([S.lost, S.kept, S.paused].sort());
      // Their version aside: one above the greatest before the swap, 2 of the paused one since
      // the point (docs/DECISIONS.md KR3-2).
      const version = 3;
      expect(restored.get(S.lost)).toEqual({ ...atPoint.get(S.lost), version, live: [] });
      expect(restored.get(S.kept)).toEqual({ ...atPoint.get(S.kept), version });
      expect(restored.get(S.paused)).toEqual({ ...atPoint.get(S.paused), version });

      // The worker's turn: the event of the restore starts the job.
      const before = new Date();
      const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
      // The published configuration of before the restore was set aside with the other events.
      const armings = ran.filter((r) => r.job === IMPORT_SCHEDULES_ARM_JOB);
      expect(armings.filter((r) => r.outcome !== 'skipped').map((r) => r.outcome)).toEqual([
        'done',
      ]);
      expect(ran.filter((r) => r.job === IMPORT_SCHEDULES_FIRE_JOB)).toEqual([]);
      const armed = await schedulesOf(a);
      const lost = armed.get(S.lost) as ScheduleState;
      expect(lost).toMatchObject({ status: 'active', version, lastCode: null });
      expect(lost.outboxId).not.toBe(atPoint.get(S.lost)?.outboxId);
      expect(lost.live).toEqual([{ id: lost.outboxId, at: lost.nextAt }]);
      expect(Date.parse(String(lost.nextAt))).toBeGreaterThan(before.getTime());
      expect(armed.get(S.kept)).toEqual({ ...atPoint.get(S.kept), version });
      expect(armed.get(S.paused)).toEqual({ ...atPoint.get(S.paused), version });

      // Once: the job again finds nothing to do.
      await commitChange(getTenantDb(a.tenantId), {
        actor,
        action: 'test.arm',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => null,
        audit: () => ({}),
        events: () => [{ topic: `job.${IMPORT_SCHEDULES_ARM_JOB}`, payload: {} }],
      });
      const again = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
      expect(again.filter((r) => r.job === IMPORT_SCHEDULES_ARM_JOB)).toHaveLength(1);
      expect(await schedulesOf(a)).toEqual(armed);
      expect(await schedulesOf(b)).toEqual(bBefore);
    },
    RUN_CASE_MS,
  );
});
