// What the procedures `webhooks.*` read and write (docs/design/part-09.md 2.16 to 2.22, 4.3): the
// endpoints of a workspace and the deliveries a person may start again. Every write is one
// `commitChange` with one audit row and one event `{ endpointId }` of the action's name, and
// follows the rules of deliver.ts: the endpoint is locked first (`for update` when it may change,
// else `for share`), what was read before decides nothing, and the time is the database's clock
// once the lock is held. No row stays `held` on an endpoint that is not paused: `resumeEndpoint`
// and disabling empty them in the transaction that changes the status.
//
// Who may do what, and whether an address, event, record type or role is allowed, is the caller's
// check (../procedures/webhooks.ts). A secret is returned by `createEndpoint` and
// `rotateEndpointSecret` only. Audit rows hold ids, the host, topics and codes: never the address,
// which may carry a token of the receiver, a secret or a payload.
import {
  type Actor,
  commitChange,
  type Json,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import {
  openSecrets,
  type SecretBox,
  SecretsUnavailableError,
  sealSecrets,
} from '../connectors/secret-box.ts';
import {
  clockOf,
  type LockedEndpoint,
  lockEndpoint,
  moveTo,
  WEBHOOKS_DELIVER_JOB,
  type WebhookOutcome,
  type WebhookTarget,
} from './deliver.ts';
import { newWebhookSecret } from './sign.ts';

/** The topic of the event `webhooks.test` sends. */
export const WEBHOOK_TEST_TOPIC = 'webhook.test';
/** Test events of one endpoint in one hour. */
export const MAX_WEBHOOK_TESTS_PER_HOUR = 10;
/** How long the secret before the last rotation still signs. */
export const WEBHOOK_SECRET_OVERLAP = '24 hours';
/** `resume` sends what was held for this long at most; what is older expires. */
export const WEBHOOK_HELD_MAX = '24 hours';

export type EndpointStatus = LockedEndpoint['status'];
export type DeliveryStatus = 'queued' | 'held' | 'delivered' | 'failed' | 'skipped' | 'expired';

/** `update` named a version that is no longer the endpoint's. */
export class WebhookVersionError extends Error {
  constructor() {
    super('the webhook endpoint was changed meanwhile');
    this.name = 'WebhookVersionError';
  }
}

const refuse = (path: string, code: string): never => {
  throw new ValidationError([{ path, code }]);
};
const unknownEndpoint = () => new NotFoundError('unknown webhook endpoint');

/** Runs `fn`; secrets that cannot be sealed or opened here refuse the change. */
function withSecrets<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return refuse('secret', 'secrets_unavailable');
    throw error;
  }
}

const noCheck = async (): Promise<void> => {};

/**
 * Throws when the caller may not have an endpoint act as its role, or may not write one. Asked in the transaction that
 * writes, so that neither the role nor the caller's rights change in between.
 */
export type RoleCheck = (tx: TenantWriteTx) => Promise<void>;

/** One change of an endpoint or its deliveries: its audit row, and its event `{ endpointId }`. */
function commitWebhook<T>(
  db: TenantDb,
  actor: Actor,
  action: string,
  endpointId: string,
  apply: (tx: TenantWriteTx) => Promise<T>,
  detail: (result: T) => Record<string, Json> = () => ({}),
  authorize: RoleCheck = noCheck,
): Promise<T> {
  return commitChange(db, {
    actor,
    action,
    object: { kind: 'webhook_endpoint', id: endpointId },
    authorize,
    validate: noCheck,
    apply,
    audit: (result) => ({ endpointId, ...detail(result) }),
    events: () => [{ topic: action, payload: { endpointId } }],
  });
}

/**
 * Locks the endpoint `for update`. With `roleId`, the role the caller's rights were checked
 * against: an endpoint made anew under the same id with another role is not the one that was
 * checked.
 */
async function lockForChange(
  tx: TenantWriteTx,
  id: string,
  roleId?: string,
): Promise<LockedEndpoint> {
  const endpoint = await lockEndpoint(tx, id, 'update');
  if (!endpoint || (roleId !== undefined && endpoint.role_id !== roleId)) throw unknownEndpoint();
  return endpoint;
}

/**
 * Refuses more than `limit` endpoints that are not disabled. Called after the write, one
 * transaction of the tenant at a time, so of two at the same moment the second counts the first.
 */
async function assertWithinLimit(tx: TenantWriteTx, limit: number): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `webhooks.endpoints:${tx.tenantId}`,
  ]);
  const [count] = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.webhook_endpoints
      where tenant_id = $1::uuid and status <> 'disabled'`,
    [tx.tenantId],
  );
  if (Number(count?.n ?? 0) > limit) refuse('id', 'too_many_endpoints');
}

// ---------- endpoints ----------

/** An endpoint as a check or a test call reads it, with the time of the read. */
export interface EndpointRead {
  id: string;
  name: string;
  roleId: string;
  version: number;
  at: Date;
  target: WebhookTarget;
}

/** The endpoint `id`; null when the tenant has none. */
export async function readEndpoint(db: TenantDb, id: string): Promise<EndpointRead | null> {
  const [row] = await db.read((tx) =>
    tx.query(
      `select name, role_id::text as role_id, version, url, host, secret_box,
              clock_timestamp() as at,
              coalesce(previous_until > clock_timestamp(), false) as previous_valid
         from tenant.webhook_endpoints where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  if (!row) return null;
  return {
    id,
    name: row.name as string,
    roleId: row.role_id as string,
    version: Number(row.version),
    at: new Date(row.at as string | Date),
    target: {
      tenantId: db.tenantId,
      endpointId: id,
      url: row.url as string,
      host: row.host as string,
      secretBox: row.secret_box as SecretBox,
      previousValid: row.previous_valid === true,
    },
  };
}

export interface EndpointSummary {
  id: string;
  name: string;
  url: string;
  events: string[];
  typeIds: string[] | null;
  roleId: string;
  status: EndpointStatus;
  pausedReason: string | null;
  consecutiveFailures: number;
  version: number;
  deliveries7d: { delivered: number; failed: number };
}

/** The tenant's endpoints, oldest first, with what became of the deliveries of seven days. */
export async function listEndpoints(db: TenantDb): Promise<EndpointSummary[]> {
  const rows = await db.read((tx) =>
    tx.query(
      `select e.id::text as id, e.name, e.url, e.events, e.type_ids::text[] as type_ids,
              e.role_id::text as role_id, e.status, e.paused_reason, e.consecutive_failures,
              e.version, coalesce(d.delivered, 0) as delivered, coalesce(d.failed, 0) as failed
         from tenant.webhook_endpoints e
         left join (
           select endpoint_id, count(*) filter (where status = 'delivered')::int as delivered,
                  count(*) filter (where status = 'failed')::int as failed
             from tenant.webhook_deliveries
            where tenant_id = $1::uuid and created_at > now() - interval '7 days'
            group by endpoint_id
         ) d on d.endpoint_id = e.id
        where e.tenant_id = $1::uuid
        order by e.created_at, e.id`,
      [tx.tenantId],
    ),
  );
  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    url: r.url as string,
    events: r.events as string[],
    typeIds: r.type_ids as string[] | null,
    roleId: r.role_id as string,
    status: r.status as EndpointStatus,
    pausedReason: r.paused_reason as string | null,
    consecutiveFailures: Number(r.consecutive_failures),
    version: Number(r.version),
    deliveries7d: { delivered: Number(r.delivered), failed: Number(r.failed) },
  }));
}

/** Where an endpoint's calls go: the address as the gate takes it, and its host. */
export interface EndpointAddress {
  url: string;
  host: string;
}

export interface NewEndpoint extends EndpointAddress {
  id: string;
  name: string;
  events: readonly string[];
  /** null: every record type. */
  typeIds: readonly string[] | null;
  roleId: string;
}

/**
 * Adds an endpoint and returns its secret (`webhook.create`). An id is taken while an endpoint has
 * it, and while deliveries of a removed one are left: they would become the new endpoint's.
 */
export async function createEndpoint(
  db: TenantDb,
  actor: Actor,
  input: NewEndpoint,
  limit: number,
  mayActAs: RoleCheck,
): Promise<{ id: string; secret: string }> {
  const { id, name, url, host, events, typeIds, roleId } = input;
  const secret = newWebhookSecret();
  const box = withSecrets(() => sealSecrets(db.tenantId, id, { current: secret }));
  await commitWebhook(
    db,
    actor,
    'webhook.create',
    id,
    async (tx) => {
      const added = await tx.query(
        `insert into tenant.webhook_endpoints (tenant_id, id, name, url, host, events, type_ids,
           role_id, secret_box, url_since, created_by, updated_by)
         select $1::uuid, $2::uuid, $3, $4, $5, $6::text[], $7::uuid[], $8::uuid, $9::jsonb,
                clock_timestamp(), $10::uuid, $10::uuid
          where not exists (select 1 from tenant.webhook_deliveries
                             where tenant_id = $1::uuid and endpoint_id = $2::uuid)
         on conflict do nothing
         returning id`,
        [
          tx.tenantId,
          id,
          name,
          url,
          host,
          events,
          typeIds,
          roleId,
          JSON.stringify(box),
          actor.userId,
        ],
      );
      if (added.length === 0) refuse('id', 'id_taken');
      await assertWithinLimit(tx, limit);
    },
    () => ({ host, events: [...events], typeIds: typeIds && [...typeIds], roleId }),
    mayActAs,
  );
  return { id, secret };
}

/** What `update` changes; a member that is absent stays. */
export interface EndpointChange {
  name?: string | undefined;
  address?: EndpointAddress | undefined;
  events?: readonly string[] | undefined;
  typeIds?: readonly string[] | null | undefined;
  status?: 'active' | 'disabled' | undefined;
}

/**
 * Ends what waits for the endpoint without a job of its own: its `held` rows, and the rows a
 * `resume` queued that its job has not reached. Answers how many.
 */
async function expireWaiting(tx: TenantWriteTx, endpointId: string): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `with ended as (
       update tenant.webhook_deliveries
          set status = 'expired', last_code = 'endpoint_off', next_at = null,
              finished_at = clock_timestamp()
        where tenant_id = $1::uuid and endpoint_id = $2::uuid
          and (status = 'held' or (status = 'queued' and outbox_id is null))
        returning 1)
     select count(*)::int as n from ended`,
    [tx.tenantId, endpointId],
  );
  return Number(row?.n ?? 0);
}

/**
 * Changes the endpoint (`webhook.update`) when it is still at `expectedVersion`. A new address
 * starts `url_since` anew; enabling a disabled endpoint clears its failures and counts it against
 * `limit`; disabling ends what waits for it. `mayWrite`: for a change that sends nothing else, without
 * the role's rights.
 */
export async function updateEndpoint(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number; roleId: string; change: EndpointChange },
  limit: number,
  mayWrite: RoleCheck,
): Promise<{ version: number }> {
  const { id, expectedVersion, roleId, change } = input;
  const { name, address, events, typeIds, status } = change;
  const { version } = await commitWebhook(
    db,
    actor,
    'webhook.update',
    id,
    async (tx) => {
      const before = await lockForChange(tx, id, roleId);
      if (before.version !== expectedVersion) throw new WebhookVersionError();
      if (status === 'active' && before.status === 'paused') refuse('status', 'paused');
      const enabled = status === 'active' && before.status === 'disabled';
      const [row] = await tx.query<{ version: number }>(
        `update tenant.webhook_endpoints
            set name = coalesce($3, name), url = coalesce($4, url), host = coalesce($5, host),
                url_since = case when $4 <> url then clock_timestamp() else url_since end,
                events = coalesce($6::text[], events),
                type_ids = case when $7::boolean then $8::uuid[] else type_ids end,
                status = coalesce($9, status),
                paused_reason = case when $9 is null then paused_reason end,
                consecutive_failures =
                  case when $10::boolean then 0 else consecutive_failures end,
                version = version + 1, updated_at = clock_timestamp(), updated_by = $11::uuid
          where tenant_id = $1::uuid and id = $2::uuid
          returning version`,
        [
          tx.tenantId,
          id,
          name ?? null,
          address?.url ?? null,
          address?.host ?? null,
          events ?? null,
          typeIds !== undefined,
          typeIds ?? null,
          status ?? null,
          enabled,
          actor.userId,
        ],
      );
      if (enabled) await assertWithinLimit(tx, limit);
      const expired = status === 'disabled' ? await expireWaiting(tx, id) : 0;
      return { version: Number(row?.version), expired };
    },
    ({ expired }) => ({
      changed: (['name', 'address', 'events', 'typeIds', 'status'] as const)
        .filter((key) => change[key] !== undefined)
        .map((key) => (key === 'address' ? 'url' : key)),
      ...(address ? { host: address.host } : {}),
      ...(events ? { events: [...events] } : {}),
      ...(typeIds === undefined ? {} : { typeIds: typeIds && [...typeIds] }),
      ...(status ? { status } : {}),
      ...(status === 'disabled' ? { expired } : {}),
    }),
    mayWrite,
  );
  return { version };
}

/**
 * Gives the endpoint a new secret and returns it (`webhook.rotate`). The one it had signs too for
 * `WEBHOOK_SECRET_OVERLAP`; an older one is dropped.
 */
export async function rotateEndpointSecret(
  db: TenantDb,
  actor: Actor,
  id: string,
  mayWrite: RoleCheck,
): Promise<{ secret: string }> {
  const secret = newWebhookSecret();
  const rotate = async (tx: TenantWriteTx) => {
    const { secret_box } = await lockForChange(tx, id);
    const box = withSecrets(() => {
      const { current } = openSecrets(tx.tenantId, id, secret_box);
      if (current === undefined) throw new SecretsUnavailableError();
      return sealSecrets(tx.tenantId, id, { current: secret, previous: current });
    });
    await tx.query(
      `update tenant.webhook_endpoints
          set secret_box = $3::jsonb, previous_until = clock_timestamp() + $4::interval,
              updated_at = clock_timestamp(), updated_by = $5::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id, JSON.stringify(box), WEBHOOK_SECRET_OVERLAP, actor.userId],
    );
  };
  await commitWebhook(db, actor, 'webhook.rotate', id, rotate, () => ({}), mayWrite);
  return { secret };
}

/** Deletes the endpoint (`webhook.remove`); its deliveries go with the cleanup job. */
export async function removeEndpoint(db: TenantDb, actor: Actor, id: string): Promise<void> {
  await commitWebhook(db, actor, 'webhook.remove', id, async (tx) => {
    await lockForChange(tx, id);
    await tx.query(
      'delete from tenant.webhook_endpoints where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, id],
    );
  });
}

/**
 * Starts a paused endpoint again (`webhook.resume`): what was held for `WEBHOOK_HELD_MAX` at most
 * is queued from its first attempt, without a job of its own (the one job `{ resume }` gives the
 * rows theirs in slices), and what is older expires. A delivery the fan-out holds at the same
 * moment is either seen here or finds the endpoint active.
 */
export async function resumeEndpoint(
  db: TenantDb,
  actor: Actor,
  input: { id: string; roleId: string },
  mayActAs: RoleCheck,
): Promise<{ queued: number; expired: number }> {
  const { id, roleId } = input;
  return commitWebhook(
    db,
    actor,
    'webhook.resume',
    id,
    async (tx) => {
      const { status } = await lockForChange(tx, id, roleId);
      if (status !== 'paused') refuse('id', 'not_paused');
      const now = await clockOf(tx);
      await tx.query(
        `update tenant.webhook_endpoints
            set status = 'active', paused_reason = null, consecutive_failures = 0,
                updated_at = $3::timestamptz, updated_by = $4::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, now, actor.userId],
      );
      const [row] = await tx.query<{ queued: number; expired: number }>(
        `with moved as (
           update tenant.webhook_deliveries d
              set status = case when h.fresh then 'queued' else 'expired' end,
                  attempts = case when h.fresh then 0 else d.attempts end,
                  next_at = case when h.fresh then $3::timestamptz end,
                  finished_at = case when h.fresh then null else $3::timestamptz end,
                  last_code = case when h.fresh then d.last_code else 'held_too_long' end,
                  outbox_id = null
             from (select id, created_at >= $3::timestamptz - $4::interval as fresh
                     from tenant.webhook_deliveries
                    where tenant_id = $1::uuid and endpoint_id = $2::uuid and status = 'held'
                      for update) h
            where d.tenant_id = $1::uuid and d.id = h.id
            returning h.fresh)
         select count(*) filter (where fresh)::int as queued,
                count(*) filter (where not fresh)::int as expired from moved`,
        [tx.tenantId, id, now, WEBHOOK_HELD_MAX],
      );
      await enqueueJob(tx, WEBHOOKS_DELIVER_JOB, { resume: id });
      return { queued: Number(row?.queued ?? 0), expired: Number(row?.expired ?? 0) };
    },
    (counts) => ({ ...counts }),
    mayActAs,
  );
}

// ---------- the test event ----------

/** The test events of the endpoint in the last hour. */
export async function recentWebhookTests(db: TenantDb, endpointId: string): Promise<number> {
  const [row] = await db.read((tx) =>
    tx.query<{ n: number }>(
      `select count(*)::int as n from tenant.webhook_deliveries
        where tenant_id = $1::uuid and endpoint_id = $2::uuid and topic = $3
          and created_at > now() - interval '1 hour'`,
      [tx.tenantId, endpointId, WEBHOOK_TEST_TOPIC],
    ),
  );
  return Number(row?.n ?? 0);
}

/** Records a test event that was sent, or could not be, as a delivery that is over. */
export async function recordWebhookTest(
  db: TenantDb,
  actor: Actor,
  sent: { endpointId: string; eventId: string; at: Date },
  outcome: WebhookOutcome,
): Promise<void> {
  const deliveryId = newId();
  const { endpointId, eventId, at } = sent;
  const status = outcome.code === null ? 'delivered' : 'failed';
  await commitWebhook(
    db,
    actor,
    'webhook.test',
    endpointId,
    async (tx) => {
      if (!(await lockEndpoint(tx, endpointId, 'share'))) throw unknownEndpoint();
      await tx.query(
        `insert into tenant.webhook_deliveries (tenant_id, id, endpoint_id, event_id, topic, status,
           attempts, last_status, last_code, last_ms, payload_bytes, created_at, delivered_at,
           finished_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, 1, $7, $8, $9, $10,
           $11::timestamptz, case when $6 = 'delivered' then $11::timestamptz end,
           clock_timestamp())`,
        [
          tx.tenantId,
          deliveryId,
          endpointId,
          eventId,
          WEBHOOK_TEST_TOPIC,
          status,
          outcome.status,
          outcome.code,
          outcome.ms,
          outcome.bytes,
          at,
        ],
      );
    },
    () => ({ deliveryId, status, httpStatus: outcome.status, code: outcome.code }),
  );
}

// ---------- deliveries ----------

export interface DeliverySummary {
  id: string;
  topic: string;
  typeId: string | null;
  recordId: string | null;
  status: DeliveryStatus;
  attempts: number;
  lastStatus: number | null;
  lastCode: string | null;
  lastMs: number | null;
  createdAt: string;
  finishedAt: string | null;
  nextAt: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CURSOR_AT = /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** The place after the last delivery of a page: its time to the microsecond, and its id. */
const encodeCursor = (at: string, id: string): string =>
  Buffer.from(`${at}|${id}`, 'utf8').toString('base64url');

/** Text of the client: only a moment that exists reaches the database. */
function decodeCursor(cursor: string): { at: string; id: string } {
  const [at = '', id = '', ...rest] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const toMillis = `${at.slice(0, 23)}Z`;
  const ms = CURSOR_AT.test(at) ? Date.parse(toMillis) : Number.NaN;
  const exists = !Number.isNaN(ms) && new Date(ms).toISOString() === toMillis;
  if (rest.length > 0 || !exists || !UUID.test(id)) return refuse('cursor', 'invalid_cursor');
  return { at, id };
}

const iso = (v: unknown): string | null => (v ? new Date(v as string | Date).toISOString() : null);

/** The endpoint's deliveries, newest first, `limit` a page; an unknown endpoint is not found. */
export async function listDeliveries(
  db: TenantDb,
  endpointId: string,
  page: { status?: DeliveryStatus | undefined; cursor?: string | undefined; limit: number },
): Promise<{ items: DeliverySummary[]; nextCursor: string | null }> {
  const after = page.cursor === undefined ? null : decodeCursor(page.cursor);
  if ((await readEndpoint(db, endpointId)) === null) throw unknownEndpoint();
  const rows = await db.read((tx) =>
    tx.query(
      `select id::text as id, topic, type_id::text as type_id, record_id::text as record_id, status,
              attempts, last_status, last_code, last_ms, created_at, finished_at, next_at,
              to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_text
         from tenant.webhook_deliveries
        where tenant_id = $1::uuid and endpoint_id = $2::uuid
          and ($3::text is null or status = $3)
          and ($4::timestamptz is null or (created_at <= $4::timestamptz
               and (created_at < $4::timestamptz or id > $5::uuid)))
        order by created_at desc, id
        limit $6::int`,
      [
        tx.tenantId,
        endpointId,
        page.status ?? null,
        after?.at ?? null,
        after?.id ?? null,
        page.limit + 1,
      ],
    ),
  );
  const shown = rows.slice(0, page.limit);
  const last = shown.at(-1);
  return {
    items: shown.map((r) => ({
      id: r.id as string,
      topic: r.topic as string,
      typeId: r.type_id as string | null,
      recordId: r.record_id as string | null,
      status: r.status as DeliveryStatus,
      attempts: Number(r.attempts),
      lastStatus: r.last_status as number | null,
      lastCode: r.last_code as string | null,
      lastMs: r.last_ms as number | null,
      createdAt: iso(r.created_at) as string,
      finishedAt: iso(r.finished_at),
      nextAt: iso(r.next_at),
    })),
    nextCursor:
      rows.length > page.limit && last
        ? encodeCursor(last.at_text as string, last.id as string)
        : null,
  };
}

const REDELIVERABLE: ReadonlySet<string> = new Set(['failed', 'expired', 'delivered', 'held']);

/** Whose a delivery is and what it is about; null for an id the tenant has not. */
export async function readDelivery(
  db: TenantDb,
  id: string,
): Promise<{
  endpointId: string;
  topic: string;
  typeId: string | null;
  recordId: string | null;
} | null> {
  if (!UUID.test(id.toLowerCase())) return null;
  const [row] = await db.read((tx) =>
    tx.query<{
      endpointId: string;
      topic: string;
      typeId: string | null;
      recordId: string | null;
    }>(
      `select endpoint_id::text as "endpointId", topic, type_id::text as "typeId",
              record_id::text as "recordId"
         from tenant.webhook_deliveries where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  return row ?? null;
}

/**
 * Queues a delivery again from its first attempt (`webhook.redeliver`), with a new job. Refused for
 * one that waits or was skipped, for one whose endpoint is not active, and for a test event, which
 * `webhooks.test` sends anew.
 */
export async function redeliver(db: TenantDb, actor: Actor, deliveryId: string): Promise<void> {
  const unknown = () => new NotFoundError('unknown webhook delivery');
  const found = await readDelivery(db, deliveryId);
  if (!found) throw unknown();
  const { endpointId } = found;
  await commitWebhook(
    db,
    actor,
    'webhook.redeliver',
    endpointId,
    async (tx) => {
      const endpoint = await lockEndpoint(tx, endpointId, 'share');
      const [row] = await tx.query<{ status: string; topic: string }>(
        `select status, topic from tenant.webhook_deliveries
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, deliveryId],
      );
      if (!row) throw unknown();
      if (
        endpoint?.status !== 'active' ||
        !REDELIVERABLE.has(row.status) ||
        row.topic === WEBHOOK_TEST_TOPIC
      ) {
        refuse('deliveryId', 'not_redeliverable');
      }
      const now = await clockOf(tx);
      await tx.query(
        `update tenant.webhook_deliveries set attempts = 0
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, deliveryId],
      );
      await moveTo(tx, [deliveryId], { status: 'queued', nextAt: now }, now);
    },
    () => ({ deliveryId }),
  );
}
