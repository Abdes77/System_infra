// The workspace of the firing tests (T09FS08): a tenant of the file's own with one record type, two
// administrators, an outside system behind the real gate, and the two ways a firing runs. An armed
// firing is run by the runner of `@erp/jobs` with its outbox row and a queue that only notes what
// became of it (`run`), so its commit records the event done as in the worker; a manual one goes the
// worker's whole way (`work`). The clock stands in 2031: what is armed under it is never due for a
// worker, whose queue keeps the database's time.
import type { ConfigObject, Json } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import {
  AUDIT_LOG_SOURCE,
  commitChange,
  type JsonObject,
  OUTBOX_SOURCE,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import { withConn } from '@erp/db/testing';
import type { TestHandler, TestReply } from '@erp/egress/testing';
import { enqueueJob, type RunOutcome, runJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { testRecordTable } from '@erp/records/testing';
import { IMPORT_SCHEDULES_FIRE_JOB } from '../../src/import-schedules/arm.ts';
import type { FireOptions } from '../../src/import-schedules/fire.ts';
import {
  type ImportScheduleRow,
  readSchedule,
  type ScheduledDefinition,
} from '../../src/import-schedules/row.ts';
import { createSchedule, type ScheduleCaller } from '../../src/import-schedules/store.ts';
import { registerImportSchedulesFireJob } from '../../src/jobs/import-schedules-fire.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { setClock } from '../../src/workflows/clock.ts';
import { type OutsideServer, startServer, tag } from '../datasources/support.ts';
import { actor, onRows, type SourceWorkspace, sourceWorkspace } from '../datasources/workspace.ts';
import type { Member } from '../procedures/support.ts';

export { actor, tag };

export const FEATURES = {
  'imports.scheduled': true,
  'records.csv': true,
  'connectors.core': true,
  'connectors.http': true,
};
export const T0 = '2031-05-05T10:00:00.000Z';
export const THING = newId();
export const F = { code: newId(), note: newId() };
export const R = {
  /** The grant and every right on the type. */
  editor: newId(),
  /** The same, without the right to create. */
  updater: newId(),
  /** The same as `editor`, the note hidden. */
  hidden: newId(),
  /** The same as `editor`, the note read-only. */
  readonly: newId(),
  /** Every right on the type and no grant. */
  writer: newId(),
};
const yes = { allow: true };
const write = { read: yes, create: yes, update: yes };
const object = (id: string, kind: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const role = (id: string, key: string, rule: unknown, grants: Record<string, true>) =>
  object(id, 'role', key, { name: { en: key }, grants, rules: { [THING]: rule } });
const EDIT = { 'config.edit.workflows': true } as const;
const objects = [
  object(THING, 'record_type', 'x_thing', {
    name: { en: 'Thing' },
    pluralName: { en: 'Things' },
    storage: 'json',
    labelFieldId: F.code,
  }),
  object(F.code, 'field', 'x_code', {
    typeId: THING,
    name: { en: 'Code' },
    order: 1,
    type: 'text',
    indexed: true,
  }),
  object(F.note, 'field', 'x_note', {
    typeId: THING,
    name: { en: 'Note' },
    order: 2,
    type: 'text',
  }),
  role(R.editor, 'x_editor', write, EDIT),
  role(R.updater, 'x_updater', { read: yes, update: yes }, EDIT),
  role(R.hidden, 'x_hidden', { ...write, fields: { [F.note]: 'hidden' } }, EDIT),
  role(R.readonly, 'x_readonly', { ...write, fields: { [F.note]: 'readonly' } }, EDIT),
  role(R.writer, 'x_writer', write, {}),
];

export interface OutsideRow {
  code: string;
  note: Json;
}
/** Rows `<prefix>-0` … with the note given. */
export const rowsOf = (prefix: string, n: number, note: Json = 'first'): OutsideRow[] =>
  Array.from({ length: n }, (_, i) => ({ code: `${prefix}-${i}`, note }));
export const replyOf = (items: readonly OutsideRow[]): TestReply => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ items }),
});

export interface ImportState {
  id: string;
  status: string;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
  created_by: string;
  chunks: number;
}
export interface PendingJob {
  id: string;
  at: string;
}

/** `last`: the queue gives up after this run; `timeLimitMs`: when the runner cuts it. */
export interface Attempt {
  last?: boolean;
  timeLimitMs?: number;
}

export interface FireWorld {
  w: SourceWorkspace;
  tenantId: string;
  out: OutsideServer;
  /** The administrator who owns the schedules, and another one. */
  anna: Member;
  bert: Member;
  /** What the job fires with; a case changes it, `reset` puts it back. */
  options: FireOptions;
  reset(): Promise<void>;
  /** Gives the member exactly this role, seen at once. */
  hold(who: Member, roleId: string): Promise<void>;
  caller(who: Member): Promise<ScheduleCaller>;
  setLimits(limits: Record<string, number>): Promise<void>;
  /**
   * A schedule of anna's, daily at 02:30 UTC, over a connection of its own that answers what
   * `answer` says at a path of its own.
   */
  schedule(
    answer: TestReply | TestHandler,
    over?: Partial<ScheduledDefinition>,
  ): Promise<Scheduled>;
  row(id: string): Promise<ImportScheduleRow>;
  /** The firings of the schedule not done yet, the soonest first. */
  pending(id: string): Promise<PendingJob[]>;
  /** The imports the schedule started, the oldest first. */
  imports(id: string): Promise<ImportState[]>;
  /** The live things whose code starts with `prefix`. */
  things(prefix: string): Promise<{ id: string; data: Record<string, unknown> }[]>;
  audits(objectId: string, action: string): Promise<{ by: string | null; detail: JsonObject }[]>;
  /** One write transaction with an audit row and an event, as every write of the product. */
  inWrite<T>(fn: (tx: TenantWriteTx) => Promise<T>): Promise<T>;
  /** Runs the job of an outbox row once; the last failure stored is `failures.at(-1)`. */
  run(outboxId: string, attempt?: Attempt): Promise<RunOutcome>;
  failures: { code: string; message: string }[];
  /** Sets the clock to the time the schedule waits for and runs its armed firing. */
  fire(id: string, attempt?: Attempt): Promise<RunOutcome>;
  /** Queues a manual firing, as `runNow` does without its limit; answers its outbox id. */
  queueManual(id: string): Promise<string>;
  /** The worker's way: runs what the tenant has due; the outcomes of the runs of `job`. */
  work(job?: string): Promise<RunOutcome[]>;
  close(): Promise<void>;
}
export interface Scheduled {
  id: string;
  connectionId: string;
  /** What the outside system answers this schedule from now on. */
  answer(next: TestReply | TestHandler): void;
  /** The requests this schedule's path received. */
  requests(): number;
}

export const at = (iso: string) => setClock(() => new Date(iso));

/** `register`: registers jobs of the case's own before the product's. */
export async function fireWorld(register: () => void = () => {}): Promise<FireWorld> {
  const out = await startServer();
  const w = await sourceWorkspace(objects, FEATURES);
  const { ws } = w;
  const { tenantId, db } = ws;
  const anna = ws.mover;
  const bert = ws.members.sales;
  const answers = new Map<string, TestReply | TestHandler>();
  out.answer((req) => {
    const next = answers.get(req.path);
    return typeof next === 'function' ? next(req) : (next ?? { status: 404 });
  });
  // The tenant's state as it is now, not as it was up to 30 seconds ago.
  const fresh = { get: (id: string) => runtimeReader().get(id) };
  const options: FireOptions = {};
  const failures: FireWorld['failures'] = [];
  const queue = {
    databaseId: 'main',
    complete: async () => true,
    send: async () => null,
    fail: async (_queue: string, _id: string, failure: { code: string; message: string }) => {
      failures.push(failure);
      return true;
    },
  } as unknown as Queue;

  resetJobs();
  register();
  registerImportSchedulesFireJob(options);
  registerServerJobs();

  const world: FireWorld = {
    w,
    tenantId,
    out,
    anna,
    bert,
    options,
    failures,
    async reset() {
      at(T0);
      failures.length = 0;
      options.runtime = fresh;
      delete options.deadlineMs;
      await world.setLimits({});
      await world.hold(anna, R.editor);
      await world.hold(bert, R.editor);
    },
    async hold(who, roleId) {
      await setUserRoles(db, actor, who.userId, [roleId]);
      resetLoaderCaches();
    },
    async caller(who) {
      const state = await fresh.get(tenantId);
      const found = await recipientAccess(db, tenantId, who.userId, 'fire-test');
      if (!state || !found) throw new Error('no access');
      const { schema, policy } = found.access;
      return {
        db,
        actor: { userId: who.userId, staffId: null, requestId: 'fire-test' },
        user: { id: who.userId },
        limits: state.limits,
        features: state.features,
        schema,
        policy,
      };
    },
    async setLimits(limits) {
      const all = { 'imports.schedules': 200, ...limits };
      await withConn('migrator', 'platform', (c) =>
        c.query(
          'update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid',
          [tenantId, JSON.stringify(all)],
        ),
      );
    },
    async schedule(answer, over = {}) {
      const id = newId();
      const path = `/items-${id}`;
      const connectionId = await w.connect({ key: `c_${tag()}` });
      answers.set(`/v1${path}`, answer);
      await createSchedule(await world.caller(anna), {
        id,
        name: 'Nightly',
        connectionId,
        operation: 'request',
        input: { method: 'GET', path },
        rows: { format: 'json', pointer: '/items' },
        mapping: [
          { from: '/code', fieldId: F.code },
          { from: '/note', fieldId: F.note },
        ],
        typeId: THING,
        schedule: { every: 'day', hour: 2, minute: 30, timeZone: 'UTC' },
        ...over,
      });
      return {
        id,
        connectionId,
        answer: (next) => {
          answers.set(`/v1${path}`, next);
        },
        requests: () => out.requests.filter((r) => r.path.endsWith(path)).length,
      };
    },
    async row(id) {
      const row = await readSchedule(db, id);
      if (!row) throw new Error('no such schedule');
      return row;
    },
    async pending(id) {
      const rows = await db.read((tx) =>
        tx.query<{ id: string; at: string }>(
          `select o.id::text as id, o.payload->>'at' as at from ${OUTBOX_SOURCE} o
            where o.tenant_id = $1::uuid and o.topic = $2 and o.payload->>'scheduleId' = $3
              and o.processed_at is null and o.attempts < 10
            order by o.available_at, o.id`,
          [tx.tenantId, `job.${IMPORT_SCHEDULES_FIRE_JOB}`, id],
        ),
      );
      return rows;
    },
    async imports(id) {
      const rows = await onRows(
        tenantId,
        `select i.id::text as id, i.status, i.created, i.updated, i.failed, i.errors,
                i.created_by::text as created_by,
                (select count(*)::int from tenant.import_chunks k
                  where k.tenant_id = i.tenant_id and k.import_id = i.id) as chunks
           from tenant.imports i where i.tenant_id = $1::uuid and i.schedule_id = $2::uuid
          order by i.created_at, i.id`,
        [id],
      );
      return rows as unknown as ImportState[];
    },
    async things(prefix) {
      const rows = await onRows(
        tenantId,
        `select id::text as id, data from ${testRecordTable()}
          where tenant_id = $1::uuid and type_id = $2::uuid and deleted_at is null
            and starts_with(data->>$3, $4)
          order by data->>$3`,
        [THING, F.code, prefix],
      );
      return rows as { id: string; data: Record<string, unknown> }[];
    },
    async audits(objectId, action) {
      const rows = await onRows(
        tenantId,
        `select a.actor_user_id::text as by, a.detail from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.object_id = $2 and a.action = $3 order by a.id`,
        [objectId, action],
      );
      return rows as { by: string | null; detail: JsonObject }[];
    },
    inWrite: (fn) =>
      commitChange(db, {
        actor,
        action: 'test.write',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: fn,
        audit: () => ({}),
        events: () => [{ topic: 'test.write', payload: {} }],
      }),
    run: (outboxId, { last = false, timeLimitMs } = {}) =>
      runJob(
        {
          id: newId(),
          queue: 'bulk',
          data: { v: 1, job: IMPORT_SCHEDULES_FIRE_JOB, tenantId, ref: outboxId, n: 0 },
          attempt: last ? 3 : 1,
          lastAttempt: last,
          createdOn: new Date(),
        },
        { queue, ...(timeLimitMs === undefined ? {} : { timeLimitMs }) },
      ),
    async fire(id, attempt) {
      const { nextAt, outboxId } = await world.row(id);
      if (!nextAt || !outboxId) throw new Error('nothing is armed');
      at(nextAt.toISOString());
      return world.run(outboxId, attempt);
    },
    queueManual: (id) =>
      world.inWrite((tx) =>
        enqueueJob(tx, IMPORT_SCHEDULES_FIRE_JOB, { scheduleId: id, at: T0, manual: true }),
      ),
    async work(job = IMPORT_SCHEDULES_FIRE_JOB) {
      const ran = await runJobsUntilIdle({ tenantIds: [tenantId] });
      // Skipped: a job a case ran itself, whose event is done.
      return ran.flatMap((r) => (r.job === job && r.outcome !== 'skipped' ? [r.outcome] : []));
    },
    async close() {
      setClock(null);
      await out.close();
      await closeJobsHarness();
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = $1::uuid', [tenantId]);
        await c.query('delete from jobs.due where tenant_id = $1::uuid', [tenantId]);
      });
      resetJobs();
    },
  };
  await world.reset();
  // What provisioning queued is done before the cases look at the tenant's jobs.
  await world.work();
  return world;
}

/** A server's answer held back until `open`; `waiting` counts the calls that arrived. */
export function heldReply(reply: () => TestReply): {
  handler: TestHandler;
  open: () => void;
  arrived: (n: number) => Promise<void>;
} {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  let waiting = 0;
  return {
    handler: async () => {
      waiting += 1;
      await opened;
      return reply();
    },
    open,
    async arrived(n) {
      const until = Date.now() + 5_000;
      while (waiting < n) {
        if (Date.now() > until) throw new Error(`${waiting} calls arrived, not ${n}`);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    },
  };
}
