// Test support of the outgoing webhooks: endpoints and deliveries written as rows (their
// procedures are not needed to test the jobs), readers of both, and the workspace with a receiver
// that the tests of `webhooks.deliver` share (`deliverBench`).
import type { ConfigObject } from '@erp/config';
import {
  type Change,
  commitChange,
  type Json,
  OUTBOX_SOURCE,
  OUTBOX_TABLES,
  type SqlRunner,
  type TenantDb,
  writePointer,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { enqueueJob, type JobContext, jobByName, nameJobAccounts } from '@erp/jobs';
import {
  closeJobsHarness,
  type RanJob,
  type RunJobsUntilIdleOptions,
  resetJobs,
  runJobsUntilIdle,
} from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { sealSecrets } from '../../src/connectors/secret-box.ts';
import { SERVER_JOB_ACCOUNTS } from '../../src/jobs/accounts.ts';
import { WEBHOOKS_DELIVER_JOB } from '../../src/webhooks/deliver.ts';
import { registerWebhookJobs } from '../../src/webhooks/jobs.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { HOOK_HOST, startWebhookReceiver, type WebhookReceiver } from './receiver.ts';

type KeptRole = 'migrator' | 'dispatch';
interface KeptConn {
  use<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
/** While a `deliverBench` is open: one connection per role. Opening one for each call takes longer than the call. */
const kept = new Map<KeptRole, KeptConn>();
let openBenches = 0;

/** Opens a connection that stays open until `close`; its callers take turns. */
function keepConn(role: KeptRole): KeptConn {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ended: Promise<void> = Promise.resolve();
  const conn = new Promise<SqlRunner>((resolve, reject) => {
    ended = withConn(role, 'tenant', (c) => {
      resolve(c);
      return released;
    });
    ended.catch(reject);
  });
  let turn: Promise<unknown> = conn.catch(() => {});
  return {
    use(fn) {
      const mine = turn.then(async () => fn(await conn));
      turn = mine.catch(() => {});
      return mine;
    },
    async close() {
      await turn;
      release();
      await ended;
    },
  };
}

/** Runs `fn` on the kept connection of the role; without an open bench on one of its own. */
function onConn<T>(role: KeptRole, fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  if (openBenches === 0) return withConn(role, 'tenant', fn);
  let conn = kept.get(role);
  if (!conn) {
    conn = keepConn(role);
    kept.set(role, conn);
  }
  return conn.use(fn);
}

/** Closes the kept connections with the last bench. */
async function benchClosed(): Promise<void> {
  openBenches -= 1;
  if (openBenches > 0) return;
  const open = [...kept.values()];
  kept.clear();
  await Promise.all(open.map((c) => c.close()));
}

/**
 * Runs `fn` as the table owner in one transaction of the tenant. Do not call it, or what uses it
 * (`ownerRows`, `patchRow`), from inside `fn`: they share the connection and take turns.
 */
export const asTableOwner = <T>(db: TenantDb, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  onConn('migrator', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
      const out = await fn(c);
      await c.query('commit');
      return out;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });

export interface EndpointInput {
  name?: string;
  events?: string[];
  /** null (the default): every record type. */
  typeIds?: string[] | null;
  status?: 'active' | 'paused' | 'disabled';
  roleId?: string;
  /** Default `HOOK_HOST`; the address is `https://<host>/in`. */
  host?: string;
  /** The signing secrets to seal; without them the box is empty and does not open. */
  secrets?: { current: string; previous?: string };
  /** The end of `previous`. */
  previousUntil?: Date;
  /** The failures counted so far. */
  failures?: number;
}

/** Writes one endpoint and resolves to its id. */
export async function addEndpoint(db: TenantDb, input: EndpointInput = {}): Promise<string> {
  const id = newId();
  const host = input.host ?? HOOK_HOST;
  const box = input.secrets ? sealSecrets(db.tenantId, id, input.secrets) : {};
  await inChange(db, (tx) =>
    tx.query(
      `insert into tenant.webhook_endpoints
         (tenant_id, id, name, url, host, events, type_ids, role_id, secret_box, status,
          previous_until, consecutive_failures)
       values ($1::uuid, $2::uuid, $3, $4, $5, $6::text[], $7::uuid[], $8::uuid, $9::jsonb, $10,
         $11::timestamptz, $12)`,
      [
        tx.tenantId,
        id,
        input.name ?? 'Endpoint',
        `https://${host}/in`,
        host,
        input.events ?? ['record.created'],
        input.typeIds ?? null,
        input.roleId ?? newId(),
        JSON.stringify(box),
        input.status ?? 'active',
        input.previousUntil ?? null,
        input.failures ?? 0,
      ],
    ),
  );
  return id;
}

/** Deletes every endpoint of the tenant; its deliveries stay. */
export const clearEndpoints = (db: TenantDb): Promise<unknown> =>
  inChange(db, (tx) =>
    tx.query('delete from tenant.webhook_endpoints where tenant_id = $1::uuid', [tx.tenantId]),
  );

export interface DeliverySeen {
  id: string;
  endpointId: string;
  eventId: string;
  topic: string;
  typeId: string | null;
  recordId: string | null;
  status: string;
  attempts: number;
  nextAt: Date | null;
  outboxId: string | null;
  createdAt: Date;
  lastStatus: number | null;
  lastCode: string | null;
  lastMs: number | null;
  payloadBytes: number | null;
  finishedAt: Date | null;
  deliveredAt: Date | null;
}

const dateOf = (v: unknown): Date | null => (v === null ? null : new Date(v as string));

/** The delivery rows of the tenant, oldest first; of one record when `recordId` is given. */
export const deliveriesOf = (db: TenantDb, recordId?: string): Promise<DeliverySeen[]> =>
  db.read(async (tx) => {
    const rows = await tx.query(
      `select id::text as id, endpoint_id::text as endpoint_id, event_id::text as event_id, topic,
              type_id::text as type_id, record_id::text as record_id, status, attempts, next_at,
              outbox_id::text as outbox_id, created_at, last_status, last_code, last_ms,
              payload_bytes, finished_at, delivered_at
         from tenant.webhook_deliveries
        where tenant_id = $1::uuid and ($2::uuid is null or record_id = $2::uuid)
        order by created_at, id`,
      [tx.tenantId, recordId ?? null],
    );
    return rows.map((r) => ({
      id: r.id as string,
      endpointId: r.endpoint_id as string,
      eventId: r.event_id as string,
      topic: r.topic as string,
      typeId: r.type_id as string | null,
      recordId: r.record_id as string | null,
      status: r.status as string,
      attempts: Number(r.attempts),
      nextAt: dateOf(r.next_at),
      outboxId: r.outbox_id as string | null,
      createdAt: new Date(r.created_at as string),
      lastStatus: r.last_status as number | null,
      lastCode: r.last_code as string | null,
      lastMs: r.last_ms as number | null,
      payloadBytes: r.payload_bytes as number | null,
      finishedAt: dateOf(r.finished_at),
      deliveredAt: dateOf(r.delivered_at),
    }));
  });

/** Takes the tenants' pointers and failures out of the shared queue tables (`afterAll`). */
export const clearQueueOf = (tenantIds: readonly string[]): Promise<void> =>
  onConn('dispatch', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenantIds]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenantIds]);
  });

export interface EndpointSeen {
  status: string;
  pausedReason: string | null;
  failures: number;
}

/** The endpoint's row, as far as a delivery can change it. */
export async function endpointOf(db: TenantDb, id: string): Promise<EndpointSeen> {
  const [row] = await db.read((tx) =>
    tx.query(
      `select status, paused_reason, consecutive_failures from tenant.webhook_endpoints
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  if (!row) throw new Error(`no endpoint ${id}`);
  return {
    status: row.status as string,
    pausedReason: row.paused_reason as string | null,
    failures: Number(row.consecutive_failures),
  };
}

/** Changes columns of one row of a webhook table, as a procedure or another job would. */
export const patchRow = (
  db: TenantDb,
  table: 'webhook_endpoints' | 'webhook_deliveries',
  id: string,
  set: string,
): Promise<void> =>
  asTableOwner(db, async (c) => {
    await c.query(
      `update tenant.${table} set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
      [db.tenantId, id],
    );
  });

/** The payloads of the tenant's events of `topic` about the endpoint, oldest first. */
export const eventsOf = (db: TenantDb, topic: string, endpointId: string): Promise<Json[]> =>
  db.read(async (tx) => {
    const rows = await tx.query(
      `select o.payload from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic = $2 and o.payload->>'endpointId' = $3
        order by o.created_at, o.id`,
      [tx.tenantId, topic, endpointId],
    );
    return rows.map((r) => r.payload as Json);
  });

/** The time the outbox row `id` is due. */
export async function dueAt(db: TenantDb, id: string): Promise<Date> {
  const [row] = await db.read((tx) =>
    tx.query(
      `select o.available_at from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  if (!row) throw new Error(`no outbox row ${id}`);
  return new Date(row.available_at as string);
}

/** Only the claim's time has come: what a run that ended after its claim waits for. */
export const claimDue = (db: TenantDb, deliveryId: string): Promise<void> =>
  patchRow(db, 'webhook_deliveries', deliveryId, 'next_at = clock_timestamp()');

/**
 * The next run of a queued delivery falls due, as the clock would make it: the row's `next_at`,
 * the outbox row of its job and a pointer to it. The pointer is written anew, because a run that
 * waits (`again`) has used up the first one.
 */
export async function makeDue(db: TenantDb, deliveryId: string): Promise<void> {
  const row = (await deliveriesOf(db)).find((d) => d.id === deliveryId);
  const outboxId = row?.outboxId;
  if (!outboxId) throw new Error(`the delivery ${deliveryId} has no job`);
  await claimDue(db, deliveryId);
  await inChange(db, async (tx) => {
    for (const table of OUTBOX_TABLES) {
      await tx.query(
        `update ${table} set available_at = now()
          where tenant_id = $1::uuid and id = $2::uuid and processed_at is null`,
        [tx.tenantId, outboxId],
      );
    }
  });
  await onConn('dispatch', (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid and outbox_id = $2::uuid', [
      db.tenantId,
      outboxId,
    ]),
  );
  await inChange(db, (tx) => writePointer(tx, { outboxId, topic: `job.${WEBHOOKS_DELIVER_JOB}` }));
}

export interface DeliveryInput {
  endpointId: string;
  topic?: string;
  typeId?: string | null;
  recordId?: string | null;
  /** The attempts made already. */
  attempts?: number;
}

/** Writes one queued delivery with its job, as the fan-out or a retry leaves it. */
export async function queueDelivery(
  db: TenantDb,
  input: DeliveryInput,
): Promise<{ id: string; eventId: string; jobId: string }> {
  const id = newId();
  const eventId = newId();
  const jobId = await inChange(db, async (tx) => {
    const outboxId = await enqueueJob(tx, WEBHOOKS_DELIVER_JOB, { deliveryId: id });
    await tx.query(
      `insert into tenant.webhook_deliveries (tenant_id, id, endpoint_id, event_id, topic, type_id,
         record_id, status, attempts, next_at, outbox_id)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::uuid, $7::uuid, 'queued', $8,
         clock_timestamp(), $9::uuid)`,
      [
        tx.tenantId,
        id,
        input.endpointId,
        eventId,
        input.topic ?? 'record.updated',
        input.typeId ?? null,
        input.recordId ?? null,
        input.attempts ?? 0,
        outboxId,
      ],
    );
    return outboxId;
  });
  return { id, eventId, jobId };
}

/** The context the runner gives a handler, for a run beside the harness; `event`: what started it. */
export const jobContext = (
  db: TenantDb,
  job: string,
  event?: JobContext['event'],
  signal: AbortSignal = new AbortController().signal,
): JobContext => ({
  job,
  tenantId: db.tenantId,
  attempt: 1,
  lastAttempt: false,
  signal,
  db,
  actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
  ...(event ? { event } : {}),
  idempotencyKey: `${job}:${event?.id ?? newId()}`,
  commit: <T>(change: Change<T>) => commitChange(db, change),
});

/**
 * Runs the handler of `webhooks.deliver` for the job `jobId` beside the harness, which runs one
 * job of a tenant at a time: for two jobs at once, and for a job that is run only here.
 */
export async function runDirectly(
  db: TenantDb,
  jobId: string,
  payload: { deliveryId: string } | { resume: string },
  signal?: AbortSignal,
): Promise<unknown> {
  const job = jobByName(WEBHOOKS_DELIVER_JOB);
  if (!job) throw new Error('webhooks.deliver is not registered');
  const event = { id: jobId, topic: `job.${job.name}`, payload, createdAt: new Date() };
  return job.handler(jobContext(db, job.name, event, signal));
}

export interface SeededDeliveries {
  endpointId: string;
  /** How many rows; default 1. */
  rows?: number;
  /** Default `queued`. */
  status?: string;
  /** Default: now. */
  createdAt?: Date;
  nextAt?: Date | null;
  outboxId?: string | null;
}

/** Writes delivery rows as they are given, without a job; resolves to their ids. */
export async function seedDeliveries(db: TenantDb, input: SeededDeliveries): Promise<string[]> {
  const ids = Array.from({ length: input.rows ?? 1 }, () => newId());
  await inChange(db, (tx) =>
    tx.query(
      `insert into tenant.webhook_deliveries (tenant_id, id, endpoint_id, event_id, topic, status,
         created_at, next_at, outbox_id)
       select $1::uuid, x, $3::uuid, x, 'record.updated', $4, $5::timestamptz, $6::timestamptz,
              $7::uuid
         from unnest($2::uuid[]) as x`,
      [
        tx.tenantId,
        ids,
        input.endpointId,
        input.status ?? 'queued',
        input.createdAt ?? new Date(),
        input.nextAt ?? null,
        input.outboxId ?? null,
      ],
    ),
  );
  return ids;
}

/** Lets nobody through before `count` callers have arrived. */
export function meeting(count: number): () => Promise<void> {
  let arrived = 0;
  let open: () => void = () => {};
  const all = new Promise<void>((resolve) => {
    open = resolve;
  });
  return () => {
    arrived += 1;
    if (arrived >= count) open();
    return all;
  };
}

/** Reads every deal in the stage `lead`. */
export const LEADS_ROLE = '0190f300-0000-7000-8000-00000009e301';
/** May read nothing. */
export const BLIND_ROLE = '0190f300-0000-7000-8000-00000009e302';
/** Reads every deal, never its amount (published by `crmWorkspace`). */
export const READER_ROLE = LIMITED_ROLE;

const role = (id: string, key: string, rules: Json): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as ConfigObject;
const roles = [
  role(LEADS_ROLE, 'x_hook_leads', {
    [DEAL]: {
      read: {
        allow: true,
        when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'lead' } } },
      },
      fields: { [AMOUNT]: 'hidden' },
    },
  }),
  role(BLIND_ROLE, 'x_hook_blind', {}),
];

export interface DeliverBench {
  ws: Workspace;
  db: TenantDb;
  receiver: WebhookReceiver;
  /** The record store of the workspace's administrator. */
  deals: RecordStore;
  /** An endpoint of the reader role with the receiver's secret. */
  endpoint(input?: EndpointInput): Promise<string>;
  /** Runs every due job of the workspace. */
  run(options?: Omit<RunJobsUntilIdleOptions, 'tenantIds'>): Promise<RanJob[]>;
  /** The delivery `id` as it is now. */
  delivery(id: string): Promise<DeliverySeen>;
  close(): Promise<void>;
}

/**
 * A workspace with the key on, the webhook jobs registered and a receiver behind the gate; `extra`
 * objects of its own are published with the roles.
 */
export async function deliverBench(extra: ConfigObject[] = []): Promise<DeliverBench> {
  const ws = await crmWorkspace('standard', [...roles, ...extra]);
  await grantFeatures(ws.tenantId, ['webhooks.core']);
  resetJobs();
  // As `registerServerJobs` does: what each job does for an account that is not open.
  nameJobAccounts(SERVER_JOB_ACCOUNTS);
  registerWebhookJobs();
  const receiver = await startWebhookReceiver();
  openBenches += 1;
  const { db } = ws;
  const { store: deals } = await principalOf(
    db,
    { kind: 'user', userId: ws.members.admin.userId, roleId: null },
    'webhook-deliver-test',
  );
  return {
    ws,
    db,
    receiver,
    deals,
    endpoint: (input = {}) =>
      addEndpoint(db, { roleId: READER_ROLE, secrets: { current: receiver.secret }, ...input }),
    run: (options = {}) =>
      runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500, ...options }),
    async delivery(id) {
      const found = (await deliveriesOf(db)).find((d) => d.id === id);
      if (!found) throw new Error(`no delivery ${id}`);
      return found;
    },
    async close() {
      await receiver.close();
      await closeJobsHarness();
      await clearQueueOf([ws.tenantId]);
      await benchClosed();
      resetJobs();
    },
  };
}

/** A queued delivery about a new record to a new endpoint, and the endpoint. */
export async function newDelivery(b: DeliverBench) {
  const row = await b.deals.create(DEAL, { values: { [NAME]: 'One', [STAGE]: 'lead' } });
  await b.run();
  const endpointId = await b.endpoint();
  const queued = await queueDelivery(b.db, { endpointId, typeId: DEAL, recordId: row.id });
  return { endpointId, ...queued };
}

/** What became of the runs of one delivery's job (a waiting run of an earlier case is not one). */
export const outcomesOf = (ran: readonly RanJob[], jobId: string) =>
  ran.filter((r) => r.ref === jobId).map((r) => r.outcome);
