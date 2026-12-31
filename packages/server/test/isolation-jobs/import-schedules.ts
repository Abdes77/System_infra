// Isolation entries of the jobs of scheduled imports (packages/server/src/jobs/import-schedules-*.ts;
// see README.md).
//
// `import_schedules.fire` runs on its queued topic with the id of a schedule. `setup` starts the
// outside system and gives B and C an active schedule each over B's connection, the rows a run that
// looked past its tenant would fire. `prepare` gives A an active schedule of its owner over a
// connection of its own; the events name A's schedule, then B's and C's. `produced` is the control: A's
// schedule called the outside system once, made one import whose record is written, and it returns the
// requests, the import and the record, which hold nothing of B or C.
//
// `import_schedules.arm` reads no payload. `setup` leaves B's and C's schedules without a job, as
// `prepare` does A's: the state the job heals. `produced` proves that A's has a job now.
import { getTenantDb, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createConnection } from '../../src/connectors/index.ts';
import { IMPORT_SCHEDULES_FIRE_JOB } from '../../src/import-schedules/arm.ts';
import { readSchedule } from '../../src/import-schedules/row.ts';
import { createSchedule } from '../../src/import-schedules/store.ts';
import { IMPORT_SCHEDULES_ARM_JOB } from '../../src/jobs/import-schedules-arm.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { HOST, type OutsideServer, startServer, tag } from '../datasources/support.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

const FIRE_TOPIC = `job.${IMPORT_SCHEDULES_FIRE_JOB}`;
const ARM_TOPIC = `job.${IMPORT_SCHEDULES_ARM_JOB}`;

/** Plain SQL as the migrator with tenant `tenantId` set, which is `$1`. */
function asMigrator<T = Record<string, unknown>>(
  tenantId: string,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = (await c.query(text, [tenantId, ...params])) as T[];
    await c.query('commit');
    return rows;
  });
}

/** An active schedule of tenant `tenantId` for the time `at`, without a job. */
async function strayScheduleOf(tenantId: string, b: TenantIds, at: Date): Promise<string> {
  const id = newId();
  await asMigrator(
    tenantId,
    `insert into tenant.import_schedules (tenant_id, id, name, connection_id, connection_pin,
       operation, input, rows, mapping, type_id, schedule, owner_user_id, next_at)
     values ($1::uuid, $2::uuid, $3, $4::uuid, '1:x', 'request',
       '{"method":"GET","path":"/items"}', '{"format":"json","pointer":"/items"}',
       jsonb_build_array(jsonb_build_object('from', '/name', 'fieldId', $5::text)), $6::uuid,
       '{"every":"day","hour":3,"minute":0,"timeZone":"UTC"}', $7::uuid, $8::timestamptz)`,
    [id, `${b.subdomain} stray`, b.connectionId, b.nameFieldId, b.sharedTypeId, b.ownerId, at],
  );
  return id;
}

/** An active schedule of A's owner over a connection of its own, monthly and not due for days. */
async function scheduleOfA(a: TenantIds): Promise<string> {
  const db = getTenantDb(a.tenantId);
  const actor = { userId: a.ownerId, staffId: null, requestId: 'k1-import-schedules' };
  const state = await runtimeReader().get(a.tenantId);
  const owner = await recipientAccess(db, a.tenantId, a.ownerId, actor.requestId);
  if (!state || !owner) throw new Error("import_schedules: A's owner has no access");
  const connectionId = newId();
  await createConnection(
    db,
    actor,
    {
      id: connectionId,
      key: `x_fire_${tag()}`,
      name: 'Outside',
      connector: 'http',
      settings: { baseUrl: `https://${HOST}/v1`, auth: 'bearer' },
      secrets: { token: `tok-${tag()}` },
    },
    { features: state.features },
  );
  const id = newId();
  await createSchedule(
    {
      db,
      actor,
      user: { id: a.ownerId },
      limits: state.limits,
      features: state.features,
      schema: owner.access.schema,
      policy: owner.access.policy,
    },
    {
      id,
      name: 'Fired',
      connectionId,
      operation: 'request',
      input: { method: 'GET', path: '/items' },
      rows: { format: 'json', pointer: '/items' },
      mapping: [{ from: '/name', fieldId: a.nameFieldId }],
      typeId: a.sharedTypeId,
      schedule: {
        every: 'month',
        monthDay: ((new Date().getUTCDate() + 13) % 28) + 1,
        hour: 3,
        minute: 0,
        timeZone: 'UTC',
      },
    },
  );
  return id;
}

let outside: OutsideServer | null = null;
/** B's and C's active schedules, and the time they and A's wait for. */
let strays: { b: string; c: string } | null = null;
let firedA: { id: string; recordName: string } | null = null;
const DUE = new Date(Date.now() - 60_000);

let armedA: string | null = null;

export const jobs: JobInputs = {
  [IMPORT_SCHEDULES_FIRE_JOB]: {
    setup: async ({ b, c }: JobCaseIds) => {
      strays = {
        b: await strayScheduleOf(b.tenantId, b, DUE),
        c: await strayScheduleOf(c.tenantId, b, DUE),
      };
      const recordName = `fired-${tag()}`;
      outside = await startServer();
      outside.json({ items: [{ name: recordName }] });
      firedA = { id: newId(), recordName };
    },
    prepare: async ({ a }) => {
      if (!firedA) throw new Error('import_schedules.fire: setup did not run');
      firedA.id = await scheduleOfA(a);
      // Due now, by the event of this case; the job made with the schedule finds another time.
      await asMigrator(
        a.tenantId,
        `update tenant.import_schedules set next_at = $3::timestamptz
          where tenant_id = $1::uuid and id = $2::uuid`,
        [firedA.id, DUE],
      );
    },
    events: ({ b, c }) => {
      const at = DUE.toISOString();
      const own = { topic: FIRE_TOPIC, payload: { scheduleId: firedA?.id ?? '', at } };
      const forged = [strays?.b, b.importScheduleId, strays?.c, c.tenantId].flatMap((id) => [
        { topic: FIRE_TOPIC, payload: { scheduleId: id ?? '', at } },
        { topic: FIRE_TOPIC, payload: { scheduleId: id ?? '', at, manual: true } },
      ]);
      return [own, ...forged];
    },
    produced: async ({ a, b, c }) => {
      const server = outside;
      outside = null;
      if (!server || !firedA || !strays) throw new Error('import_schedules.fire: not prepared');
      await server.close();
      const row = await readSchedule(getTenantDb(a.tenantId), firedA.id);
      if (server.requests.length !== 1) {
        throw new Error(`the outside system was called ${server.requests.length} times, not once`);
      }
      if (row?.lastCode !== null || !row.nextAt || row.nextAt <= DUE) {
        throw new Error(`A's schedule did not fire: ${row?.lastCode}`);
      }
      const imports = await asMigrator<{ schedule_id: string; status: string; created: number }>(
        a.tenantId,
        `select id::text as id, schedule_id::text as schedule_id, status, created, header
           from tenant.imports where tenant_id = $1::uuid and schedule_id = $2::uuid`,
        [firedA.id],
      );
      if (imports.length !== 1 || imports[0]?.status !== 'done' || imports[0].created !== 1) {
        throw new Error("A's schedule did not import its one row");
      }
      for (const [tenantId, id] of [
        [b.tenantId, strays.b],
        [c.tenantId, strays.c],
      ] as const) {
        const other = await readSchedule(getTenantDb(tenantId), id);
        if (other?.lastFiredAt !== null || other.nextAt?.getTime() !== DUE.getTime()) {
          throw new Error("a schedule of B or C was fired or armed by A's run");
        }
      }
      return [server.requests, imports, row];
    },
  },
  [IMPORT_SCHEDULES_ARM_JOB]: {
    setup: async ({ b, c }: JobCaseIds) => {
      await strayScheduleOf(b.tenantId, b, DUE);
      await strayScheduleOf(c.tenantId, b, DUE);
    },
    prepare: async ({ a }) => {
      armedA = await scheduleOfA(a);
      await asMigrator(
        a.tenantId,
        `update tenant.import_schedules set outbox_id = $3::uuid, next_at = $4::timestamptz
          where tenant_id = $1::uuid and id = $2::uuid`,
        [armedA, newId(), DUE],
      );
    },
    events: ({ b, c }) => [
      { topic: ARM_TOPIC, payload: {} },
      { topic: ARM_TOPIC, payload: { tenantId: b.tenantId, scheduleId: b.importScheduleId } },
      { topic: ARM_TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      if (!armedA) throw new Error('import_schedules.arm: prepare did not run');
      const row = await readSchedule(getTenantDb(a.tenantId), armedA);
      const jobsOfA = await asMigrator<{ payload: { at: string } }>(
        a.tenantId,
        `select o.payload from ${OUTBOX_SOURCE} o
          where o.tenant_id = $1::uuid and o.id = $2::uuid and o.processed_at is null`,
        [row?.outboxId ?? null],
      );
      if (!row?.nextAt || row.nextAt <= new Date()) throw new Error("A's schedule was not armed");
      if (jobsOfA[0]?.payload.at !== row.nextAt.toISOString()) {
        throw new Error("A's schedule has no job for its next time");
      }
      return [row, jobsOfA];
    },
  },
};
