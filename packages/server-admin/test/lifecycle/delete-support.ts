// Helpers of the deletion tests (T11FS05, docs/design/part-11.md 2.10, 2.11, 4.6): local stores in
// fresh folders, closed tenants, audit rows planted in both audit tables, the audit log as the
// database holds it and as the retained files hold it, and a deletion run to its end through the
// lifecycle tick's inline run, with a stop after every phase and budget stops in between.
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { AUDIT_LOG_SOURCE, type JsonObject, type SqlRunner, uuid7Floor } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createLocalObjectStore, type LocalObjectStore } from '@erp/server/adapters';
import { findOrCreateUser } from '@erp/server/auth';
import { seedTenant } from '@erp/server/testing';
import { expect, vi } from 'vitest';
import {
  closedInvoice,
  documentWrite,
  draftInvoice,
  fullRow,
  must,
  newEntity,
  put,
} from '../../../db/test/documents/support.ts';
import type { LifecycleRunner, OperationState } from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';

export const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

/** Fresh folders for the object store (FILES_DIR) and the ops store (OPS_DIR), stubbed. */
export function stubStores(): { objectsDir: string; opsDir: string; objects: LocalObjectStore } {
  const objectsDir = mkdtempSync(join(tmpdir(), 'erp-delete-objects-'));
  const opsDir = mkdtempSync(join(tmpdir(), 'erp-delete-ops-'));
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('OPS_S3_BUCKET', '');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', objectsDir);
  vi.stubEnv('OPS_DIR', opsDir);
  return { objectsDir, opsDir, objects: createLocalObjectStore(objectsDir) };
}

/** A seeded tenant, closed unless `active`. */
export async function newTenant(
  label: string,
  state: 'closed' | 'active' = 'closed',
): Promise<{ tenantId: string; subdomain: string }> {
  const subdomain = unique(label);
  const seeded = await seedTenant({
    subdomain,
    plan: 'standard',
    users: [`${unique(label)}@example.test`],
  });
  if (state === 'closed') await setStatus(seeded.tenantId, 'closed');
  return { tenantId: seeded.tenantId, subdomain };
}

/**
 * A fake inbox of this process's own when it has none: without a mail provider the hourly part tells
 * nobody and makes nothing (`canSendEmail`). Called at the top of a file, before any case.
 */
export function useFakeInbox(): void {
  process.env.FAKE_INBOX_DIR ||= mkdtempSync(join(tmpdir(), 'erp-delete-inbox-'));
}

/** The key of the automatic deletion (`lifecycle.auto_delete`) by the tenant's override, on or off. */
export async function setAutoDelete(tenantId: string, on = true): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, jsonb_build_object('lifecycle.auto_delete', $2::boolean))
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, on],
    ),
  );
}

/** A new person responsible for payment of the tenant; their address. */
export async function giveBillingUser(tenantId: string): Promise<string> {
  const email = `${unique('t11f-billing-')}@example.test`;
  const userId = await findOrCreateUser(email);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)
       on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [tenantId, userId],
    ),
  );
  return email;
}

export async function setStatus(tenantId: string, status: 'closed' | 'active'): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenants
          set status = $2, closed_at = case when $2 = 'closed' then now() end
        where id = $1::uuid`,
      [tenantId, status],
    ),
  );
}

/** The tenant's `closed_at` as the deletion keeps it: ISO UTC in milliseconds. */
export async function closedAtOf(tenantId: string): Promise<string | null> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ at: string | null }>(
      `select to_char(closed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
         from platform.tenants where id = $1::uuid`,
      [tenantId],
    ),
  );
  return row?.at ?? null;
}

/** One row of `tenant.file_objects` and its bytes in the object store. */
export async function storeTenantFile(
  objects: LocalObjectStore,
  tenantId: string,
  text: string,
): Promise<string> {
  const id = newId();
  await inTenant(tenantId, (q) =>
    q(
      `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status)
       values ($1, $2, 'attachment', 'f.txt', 'text/plain', $3, 'clean')`,
      [tenantId, id, text.length],
    ),
  );
  await objects.write({
    tenantId,
    fileId: id,
    contentType: 'text/plain',
    bytes: new Uint8Array(Buffer.from(text)),
  });
  return id;
}

/**
 * The one process that waits for a lock `pid` holds, once there is one. Not one that waits for its
 * virtual transaction: an index built concurrently by another file does so for every open one. Read
 * from `pg_locks`, which every role sees whole (`wait_event` of another role's session is null).
 */
export const waiterFor = (pid: number): Promise<number> =>
  vi.waitFor(
    async () => {
      const rows = await withConn('migrator', 'platform', (c) =>
        c.query<{ pid: number }>(
          `select pid from pg_locks
          where not granted and locktype <> 'virtualxid' and $1::int = any(pg_blocking_pids(pid))`,
          [pid],
        ),
      );
      expect(rows).toHaveLength(1);
      return rows[0]?.pid as number;
    },
    { timeout: 4_000, interval: 20 },
  );

/** Runs `fn` with `console.error` silent (the tick reports a planted throw there). */
export async function quietly<T>(run: () => Promise<T>): Promise<T> {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    return await run();
  } finally {
    error.mockRestore();
  }
}

/** Runs `fn` on the tenant database as the migrator with the tenant set, in one transaction. */
export async function inTenant<T>(
  tenantId: string,
  fn: (q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query(`select set_config('TimeZone', 'UTC', true)`);
      const out = await fn((sql, params) => c.query(sql, params ?? []));
      await c.query('commit');
      return out;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/**
 * An invoice of the tenant in `state`, brought there by the steps the guards of the database allow; a
 * posted and a reversed one has a line and a tax row. Answers the ids of what was made.
 */
export async function plantInvoice(
  tenantId: string,
  state: 'draft' | 'posted' | 'reversed',
): Promise<{ entity: string; invoice: string; line?: string; tax?: string }> {
  return inTenant(tenantId, async (query) => {
    const c = { query } as SqlRunner;
    const entity = await newEntity(c, tenantId);
    return state === 'draft'
      ? { entity, invoice: await draftInvoice(c, tenantId, entity) }
      : { entity, ...(await closedInvoice(c, tenantId, entity, state)) };
  });
}

/** Runs `fn` for the tenant as the app does: its role, its row security and the mark of a closing. */
export async function asApp<T>(tenantId: string, fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('client', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select hosting.enter($1::uuid, 'main', true)`, [tenantId]);
      const out = await fn(c);
      await c.query('commit');
      return out;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** A posted document of the tenant that payments can be planted on. */
export interface PostedDocument {
  tenantId: string;
  entity: string;
  invoice: string;
}

/** A posted invoice or credit note of a new legal entity, without lines. */
export async function plantPosted(
  tenantId: string,
  kind: 'invoice' | 'credit_note' = 'invoice',
): Promise<PostedDocument> {
  return inTenant(tenantId, async (query) => {
    const c = { query } as SqlRunner;
    const entity = await newEntity(c, tenantId);
    await documentWrite(c, true);
    const row = await fullRow(c, 'rt_invoice', tenantId, {
      legal_entity_id: entity,
      kind,
      status: 'draft',
      number: `F-${newId()}`,
    });
    await put(c, 'rt_invoice', row);
    await must(c, `update tenant.rt_invoice set status = 'posted' where id = $1::uuid`, [row.id]);
    await documentWrite(c, false);
    return { tenantId, entity, invoice: String(row.id) };
  });
}

/** What a payment changes on its invoice, the version included (`invoicing.payments.record`). */
async function raiseInvoice(c: SqlRunner, { tenantId, invoice }: PostedDocument): Promise<void> {
  await documentWrite(c, true);
  await must(
    c,
    `update tenant.rt_invoice
        set paid_amount = coalesce(paid_amount, 0) + 1, paid_amount_currency = 'SEK',
            version = version + 1
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tenantId, invoice],
  );
  await documentWrite(c, false);
}

/**
 * A payment of the document in one transaction with the change of its invoice, as the app writes both;
 * answers its id. `at` is its `created_at`, default now; `alone` leaves the invoice as it was.
 */
export function plantPayment(
  on: PostedDocument,
  { at, alone = false }: { at?: string; alone?: boolean } = {},
): Promise<string> {
  return asApp(on.tenantId, async (c) => {
    const id = newId();
    await c.query(
      `insert into tenant.invoicing_payments
         (tenant_id, id, document_id, legal_entity_id, paid_on, amount, currency, method, reference,
          created_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, '2026-03-20', 12500, 'SEK', 'bank',
               'ref ' || $2::text, coalesce($5::timestamptz, now()))`,
      [on.tenantId, id, on.invoice, on.entity, at ?? null],
    );
    if (!alone) await raiseInvoice(c, on);
    return id;
  });
}

/** The void of a payment of the document, with the change of its invoice unless `alone`. */
export function plantVoid(
  on: PostedDocument,
  paymentId: string,
  { alone = false }: { alone?: boolean } = {},
): Promise<void> {
  return asApp(on.tenantId, async (c) => {
    await must(
      c,
      `update tenant.invoicing_payments set voided_at = now(), void_reason = 'entered twice'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [on.tenantId, paymentId],
    );
    if (!alone) await raiseInvoice(c, on);
  });
}

/** An invoice of the tenant in `state`, posted at `at`, with two lines, one more that was removed, and a tax row. */
export async function plantDocument(
  tenantId: string,
  at: string,
  state: 'draft' | 'posted' | 'reversed' = 'posted',
  entity?: string,
): Promise<string> {
  return inTenant(tenantId, async (query) => {
    const c = { query } as SqlRunner;
    const owner = entity ?? (await newEntity(c, tenantId));
    await documentWrite(c, true);
    const invoice = await fullRow(c, 'rt_invoice', tenantId, {
      legal_entity_id: owner,
      status: 'draft',
      number: `F-${newId()}`,
      posted_at: at,
    });
    await put(c, 'rt_invoice', invoice);
    const own = { invoice_id: invoice.id as string };
    // The one with the later place first: the file has them by place.
    for (const over of [{ position: '2' }, { position: '1' }, { position: '3', deleted_at: at }]) {
      await put(
        c,
        'rt_invoice_line',
        await fullRow(c, 'rt_invoice_line', tenantId, { ...own, ...over } as JsonObject),
      );
    }
    await put(c, 'rt_invoice_tax', await fullRow(c, 'rt_invoice_tax', tenantId, own));
    const steps = { draft: [], posted: ['posted'], reversed: ['posted', 'reversed'] }[state];
    for (const status of steps) {
      await must(c, 'update tenant.rt_invoice set status = $2 where id = $1::uuid', [
        invoice.id,
        status,
      ]);
    }
    await documentWrite(c, false);
    return String(invoice.id);
  });
}

/** What `plantDocumentFile` stores: for which document of whom, as which kind, and what is in it. */
export type PlantedFile = [tenantId: string, documentId: string, kind: string, text: string];

/** A stored file of a document: its object and both rows, as `storeDocumentFile` writes them. */
export async function plantDocumentFile(
  stores: { objectsDir: string; objects: LocalObjectStore },
  ...[tenantId, documentId, kind, text]: PlantedFile
): Promise<{ fileId: string; path: string }> {
  const fileId = newId();
  const bytes = Buffer.from(text);
  const contentType = kind === 'pdf' ? 'application/pdf' : 'application/xml';
  await stores.objects.write({ tenantId, fileId, contentType, bytes: new Uint8Array(bytes) });
  await inTenant(tenantId, async (q) => {
    await q(
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
       values ($1, $2, 'document', $3, $4, $5, 'clean')`,
      [tenantId, fileId, `Invoice ${kind}`, contentType, bytes.length],
    );
    await q(
      `insert into tenant.document_renders
         (tenant_id, id, type_id, document_id, kind, file_id, content_type, bytes, sha256)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        tenantId,
        newId(),
        newId(),
        documentId,
        kind,
        fileId,
        contentType,
        bytes.length,
        createHash('sha256').update(bytes).digest('hex'),
      ],
    );
  });
  const path = readdirSync(join(stores.objectsDir, 't', tenantId), { recursive: true })
    .map(String)
    .find((name) => name.endsWith(fileId));
  if (!path) throw new Error('the object is not in its folder');
  return { fileId, path: join(stores.objectsDir, 't', tenantId, path) };
}

/**
 * Brings the refund that `plantEveryTable` planted to its end, for an open one holds the deletion
 * (`open-refunds.ts`): the payment was paid and the provider refused to give the money back, as
 * `settleRefused` stores it (packages/server/src/tenant-payments/refunds.ts). Both rows stay.
 */
export async function settlePlantedRefund(tenantId: string): Promise<void> {
  await inTenant(tenantId, async (q) => {
    const paid = await q(
      `update tenant.payments p
          set session_id = 'cs_planted', intent_id = 'pi_planted', state = 'paid', paid_at = now(),
              received_minor = p.amount_minor, received_currency = p.currency,
              merged_look_at = now(), looked_at = now(), updated_at = now()
         from tenant.payment_refunds r
        where p.tenant_id = $1::uuid and p.state = 'started'
          and r.tenant_id = p.tenant_id and r.payment_id = p.id and r.state = 'asked'
        returning p.id`,
      [tenantId],
    );
    const refused = await q(
      `update tenant.payment_refunds
          set state = 'failed', error_code = 'balance_insufficient', updated_at = now()
        where tenant_id = $1::uuid and state = 'asked' and provider_refund_id is null
        returning id`,
      [tenantId],
    );
    expect([paid.length, refused.length]).toEqual([1, 1]);
  });
}

/**
 * Brings the advertising charge that `plantEveryTable` planted to its end: a draft can still be paid,
 * so the deletion would end it itself (`isCollecting`), which adds a row to the audit log. It is void
 * and never had an invoice, as after a stop. The row stays.
 */
export async function settlePlantedCharge(tenantId: string): Promise<void> {
  const settled = await inTenant(tenantId, (q) =>
    q(
      `update tenant.ads_charges set state = 'void', next_at = null, updated_at = now()
        where tenant_id = $1::uuid and state = 'draft' returning id`,
      [tenantId],
    ),
  );
  expect(settled).toHaveLength(1);
}

export interface PlantedAudit {
  table: 'audit_log' | 'audit_log_v2';
  id: string;
  at: string;
}

/** An id as `newId()` makes it at that time: the part of a dated table goes by the time in the id. */
export const idAt = (at: Date): string => uuid7Floor(at).slice(0, 14) + newId().slice(14);

/**
 * `count` rows to plant as written at `at`. A file that names its months from one reading of the
 * clock gives that same time: a row of another month, when one turns during the run, is in no part
 * the file looks at.
 */
export const auditRowsAt = (at: Date, count: number): PlantedAudit[] =>
  Array.from({ length: count }, () => ({
    table: 'audit_log_v2' as const,
    id: idAt(at),
    at: at.toISOString().replace('Z', '123Z'),
  }));

/** Audit rows of the tenant in the named tables, each with a detail that names its id. */
export async function plantAudit(tenantId: string, rows: readonly PlantedAudit[]): Promise<void> {
  await inTenant(tenantId, async (q) => {
    for (const r of rows) {
      await q(
        `insert into tenant.${r.table}
           (tenant_id, id, at, action, object_kind, object_id, detail, request_id)
         values ($1::uuid, $2::uuid, $3::timestamptz, 'test.planted', 'test', $2::text,
                 jsonb_build_object('planted', $2::text, 'big', 12345678901234567890::numeric),
                 'req-delete-test')`,
        [tenantId, r.id, r.at],
      );
    }
  });
}

/** The tenant's audit log as the database holds it: id → the row as JSON (times in UTC). */
export async function auditLog(tenantId: string): Promise<Map<string, unknown>> {
  const rows = await inTenant(tenantId, (q) =>
    q(
      `select a.id::text as id, to_jsonb(a)::text as line from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid`,
      [tenantId],
    ),
  );
  return new Map(rows.map((r) => [String(r.id), JSON.parse(String(r.line))]));
}

/** Rows of each audit table of the tenant. */
export async function auditCounts(
  tenantId: string,
): Promise<{ audit_log: number; audit_log_v2: number }> {
  return inTenant(tenantId, async (q) => {
    const [old] = await q('select count(*)::int as n from tenant.audit_log where tenant_id = $1', [
      tenantId,
    ]);
    const [v2] = await q(
      'select count(*)::int as n from tenant.audit_log_v2 where tenant_id = $1',
      [tenantId],
    );
    return { audit_log: Number(old?.n), audit_log_v2: Number(v2?.n) };
  });
}

/** The rows of a retained file of the ops store, parsed. */
export async function retainedLines(key: string): Promise<Record<string, unknown>[]> {
  const store = opsStore();
  if (!store) throw new Error('no ops store');
  const bytes = await store.read(key);
  if (!bytes) throw new Error(`no retained file ${key}`);
  return gunzipSync(Buffer.from(bytes))
    .toString('utf8')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

/** The registered retained files of the tenant, oldest period first. */
export async function registered(tenantId: string) {
  return withConn('migrator', 'platform', (c) =>
    c.query<{
      object_key: string;
      kind: string;
      source: string;
      period_from: string;
      period_to: string;
      expires_at: string;
      rows: string;
      bytes: string;
      sha256: string;
    }>(
      `select object_key, kind, source,
              to_char(period_from at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as period_from,
              to_char(period_to at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as period_to,
              to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as expires_at,
              rows, bytes, sha256
         from platform.retained_archives where tenant_id = $1::uuid
        order by period_from, object_key`,
      [tenantId],
    ),
  );
}

/** `count(*)` of `from <sql>` on the platform database, `$1` being the tenant id. */
export const platformCount = async (sql: string, tenantId: string): Promise<number> =>
  Number(
    (
      await withConn('migrator', 'platform', (c) =>
        c.query<{ n: number }>(`select count(*)::int as n from ${sql}`, [tenantId]),
      )
    )[0]?.n ?? -1,
  );

/** The operation row as the migrator reads it. */
export async function operationRow(id: string) {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{
      state: OperationState;
      error_code: string | null;
      requested_by: string | null;
      not_before: Date;
      notice_sent_at: Date | null;
      result: Record<string, unknown> | null;
      progress: Record<string, unknown>;
      cursor: Record<string, unknown>;
    }>(
      `select state, error_code, requested_by::text as requested_by, not_before, notice_sent_at,
              result, progress, cursor
         from platform.tenant_operations where id = $1::uuid`,
      [id],
    ),
  );
  return row;
}

export interface RunToEndOptions {
  runner: LifecycleRunner;
  /** Milliseconds of each inline run's budget on the fake clock. */
  budgetMs?: number;
  /** Milliseconds the fake clock moves at each reading (budget stops inside the phases). */
  step?: number;
  /** Called between two inline runs. */
  between?: (state: OperationState | null) => Promise<void> | void;
  maxRuns?: number;
  /** The clock of each run instead of the one `step` moves. */
  clock?: () => number;
  /** The start of the tick's time line; default the time now. */
  base?: Date;
  /** The database's time; default the database's own. */
  databaseNow?: () => Promise<Date>;
}

/**
 * Runs operation `id` inline until it ends: each run starts 61 s later on the tick's time line
 * (past the lease a throw kept) with a fake clock moved `step` ms at each reading. Answers the
 * last state and how many runs it took.
 */
export async function runToEnd(
  id: string,
  options: RunToEndOptions,
): Promise<{ state: OperationState | null; runs: number }> {
  const base = (options.base ?? new Date()).getTime();
  let state: OperationState | null = null;
  let runs = 0;
  const max = options.maxRuns ?? 200;
  while (runs < max) {
    runs += 1;
    let t = 0;
    const step = options.step ?? 0;
    state = await runOperationInline(id, options.budgetMs ?? 60_000, {
      now: new Date(base + runs * 61_000),
      clock:
        options.clock ??
        (() => {
          t += step;
          return t;
        }),
      seams: {
        runners: { delete: options.runner },
        ...(options.databaseNow ? { databaseNow: options.databaseNow } : {}),
      },
    });
    if (state === 'done' || state === 'failed' || state === 'cancelled') break;
    if (state === 'queued') break;
    await options.between?.(state);
  }
  return { state, runs };
}
