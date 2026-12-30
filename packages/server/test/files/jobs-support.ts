// Helpers of the file job tests (step T03S16): rows of `tenant.file_objects` written straight
// into a test tenant with a chosen age, the bytes in the local store, and a job context as the
// runner gives it.
import { commitChange, type Json, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import type { ObjectStore } from '../../src/adapters/object-store.ts';
import { bytesOf } from './support.ts';

/** Runs `sql` inside tenant `t` as the admin role and commits. */
export const inTenant = <T>(t: TestTenant, sql: string, params: unknown[] = []) =>
  withConn('admin', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

/** A plan with the feature `core`, which the file jobs name. */
export async function corePlan(prefix: string): Promise<string> {
  const plan = `${prefix}${newId().replaceAll('-', '').slice(-12)}`;
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.plans (key, name) values ($1, $1) on conflict do nothing', [
      plan,
    ]);
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')
       on conflict do nothing`,
      [plan],
    );
  });
  return plan;
}

export interface FileSpec {
  kind?: 'attachment' | 'logo' | 'intake_file';
  /** The uploader; default somebody new, and nobody for a file of a module. */
  by?: string | null;
  status: 'uploading' | 'scanning' | 'clean' | 'infected' | 'failed';
  /** Age of `created_at`, as an SQL interval (`'25 hours'`); default now. */
  age?: string;
  /** Held by a record (type, record and field ids set, `attached_at` = `created_at`). */
  attached?: boolean;
  /** A module holds it outside any record: `attached_at` set, no record and no uploader. */
  module?: boolean;
  /** `detached_at` this long ago (implies `attached`, unless a module held it). */
  detachedAgo?: string;
  /** `scanned_at` this long ago. */
  scannedAgo?: string;
  /** The stored bytes; default a short text. None are written for `null`. */
  bytes?: string | null;
}

/** Writes one file row (and its bytes, unless `bytes: null`) into tenant `t`; answers its id. */
export async function fileRow(t: TestTenant, store: ObjectStore, spec: FileSpec): Promise<string> {
  const id = newId();
  const module = spec.module === true;
  const attached = !module && (spec.attached === true || spec.detachedAgo !== undefined);
  await inTenant(
    t,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by,
        type_id, record_id, field_id, attached_at, detached_at, scanned_at, created_at)
     values ($1::uuid, $2::uuid, $3, 'file.txt', 'text/plain', 10, null, $4, $5::uuid,
             $6::uuid, $7::uuid, $8::uuid,
             case when $9 then now() - $10::interval end,
             now() - $11::interval, now() - $12::interval,
             now() - $10::interval)`,
    [
      t.tenantId,
      id,
      spec.kind ?? 'attachment',
      spec.status,
      spec.by === undefined ? (module ? null : newId()) : spec.by,
      attached ? newId() : null,
      attached ? newId() : null,
      attached ? newId() : null,
      attached || module,
      spec.age ?? '0 seconds',
      spec.detachedAgo ?? null,
      spec.scannedAgo ?? null,
    ],
  );
  if (spec.bytes !== null) {
    await store.write({
      tenantId: t.tenantId,
      fileId: id,
      contentType: 'text/plain',
      bytes: bytesOf(spec.bytes ?? `file ${id}`),
    });
  }
  return id;
}

export interface FileState {
  status: string;
  deleted: boolean;
  scanned: boolean;
  scan_detail: string | null;
}

/** Status, whether `deleted_at` and `scanned_at` are set, and `scan_detail` of a file. */
export async function fileState(t: TestTenant, id: string): Promise<FileState | undefined> {
  const [row] = await inTenant<FileState>(
    t,
    `select status, deleted_at is not null as deleted, scanned_at is not null as scanned,
            scan_detail from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid`,
    [t.tenantId, id],
  );
  return row;
}

/** Whether the store still holds the file's bytes. */
export const hasBytes = async (store: ObjectStore, t: TestTenant, fileId: string) =>
  (await store.stat({ tenantId: t.tenantId, fileId })) !== null;

/** The audit rows and the outbox rows of tenant `t`, oldest first (what a run wrote). */
export async function writesOf(t: TestTenant): Promise<{ audit: unknown[]; outbox: unknown[] }> {
  const audit = await inTenant(
    t,
    `select action, object_id::text as object, detail from tenant.audit_log
      where tenant_id = $1::uuid and action like 'file.%' order by at, id`,
    [t.tenantId],
  );
  const outbox = await inTenant(
    t,
    `select topic, payload from tenant.outbox
      where tenant_id = $1::uuid and (topic like 'files.%' or topic = 'job.files.scan')
      order by created_at, id`,
    [t.tenantId],
  );
  return { audit, outbox };
}

/** A context as the runner gives it to `job` in tenant `db`, for an event of `payload`. */
export function contextOf(
  job: string,
  db: TenantDb,
  payload: Json | undefined,
  over: { signal?: AbortSignal; createdAt?: Date } = {},
): JobContext {
  const eventId = newId();
  return {
    job,
    tenantId: db.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: over.signal ?? new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    ...(payload === undefined
      ? {}
      : {
          event: {
            id: eventId,
            topic: `job.${job}`,
            payload,
            createdAt: over.createdAt ?? new Date(),
          },
        }),
    idempotencyKey: payload === undefined ? `${job}:${db.tenantId}:now` : `${job}:${eventId}`,
    commit: (change) => commitChange(db, change),
  };
}
