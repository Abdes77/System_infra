// Helpers of the swap tests of a tenant restore (TRST1S06; `swap.test.ts`). `support.ts` holds the
// tenants, the staff member and the capture kit; this file reads and writes a tenant's rows as
// the migrator (the tenant set), reads the capture of a tenant's database through the admin
// role's snapshot handle, and compares the two.
import {
  AUDIT_LOG_SOURCE,
  closeSnapshot,
  getTenantDb,
  type JsonObject,
  type SqlRunner,
  snapshotTenantDb,
  WAREHOUSE_UNSET,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { fakeSnapshotDatabases } from '@erp/db/snapshot-fake';
import { pollUntil, withConn } from '@erp/db/testing';
import { expect } from 'vitest';
import { insertSql } from '../../../db/test/contract/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';

export type Query = SqlRunner['query'];

/** The tenant's database id (lower case). */
export async function databaseOf(tenantId: string): Promise<string> {
  const [row] = await withConn('migrator', 'platform', (conn) =>
    conn.query<{ database_id: string }>(
      'select database_id from platform.tenants where id = $1::uuid',
      [tenantId],
    ),
  );
  return String(row?.database_id ?? 'main').toLowerCase();
}

/** The target of a tenant's database for `withConn`. */
export async function targetOf(tenantId: string): Promise<'tenant' | `tenant:${string}`> {
  const id = await databaseOf(tenantId);
  return id === 'main' ? 'tenant' : `tenant:${id}`;
}

/** Runs `fn` in one committed transaction on the tenant's database as the migrator, the tenant set. */
export async function onTenant<T>(tenantId: string, fn: (q: Query) => Promise<T>): Promise<T> {
  return withConn('migrator', await targetOf(tenantId), async (conn) => {
    await conn.query('begin');
    try {
      await conn.query(
        `select set_config('app.tenant_id', $1, true), set_config('TimeZone', 'UTC', true)`,
        [tenantId],
      );
      const out = await fn((text, params) => conn.query(text, params));
      await conn.query('commit');
      return out;
    } catch (error) {
      await conn.query('rollback');
      throw error;
    }
  });
}

const ident = (name: string): string => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`not a plain name: ${name}`);
  return `"${name}"`;
};

/** The tables of schema `tenant` with their primary key as SQL (`t.<col>, ...`). */
export async function tenantTables(q: Query): Promise<{ name: string; key: string }[]> {
  const rows = await q(
    `select c.relname::text as name,
            (select string_agg(format('t.%I', a.attname), ', ' order by k.ord)
               from pg_catalog.pg_index i
               cross join lateral unnest(i.indkey::int2[]) with ordinality k(attnum, ord)
               join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
              where i.indrelid = c.oid and i.indisprimary) as key
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
      order by 1`,
  );
  return rows.map((r) => ({ name: String(r.name), key: String(r.key) }));
}

export interface StateRow {
  /** `xmin` and `md5(row::text)`. */
  print: string;
  /** The row as text. */
  text: string;
}

/** Every row of the tenant in every tenant table: `<table>|<key>` to `xmin`, hash and text. */
export async function tenantState(tenantId: string): Promise<Map<string, StateRow>> {
  const out = new Map<string, StateRow>();
  await onTenant(tenantId, async (q) => {
    for (const t of await tenantTables(q)) {
      const rows = await q(
        `select json_build_array(${t.key})::text as k, t.xmin::text as x, md5(t::text) as h,
                t::text as t
           from tenant.${ident(t.name)} t where t.tenant_id = $1::uuid`,
        [tenantId],
      );
      for (const r of rows) {
        out.set(`${t.name}|${String(r.k)}`, { print: `${r.x}|${r.h}`, text: String(r.t) });
      }
    }
  });
  return out;
}

/** What changed between two states: keys removed, keys whose print changed, keys added. */
export function stateDiff(
  before: Map<string, StateRow>,
  after: Map<string, StateRow>,
): { removed: string[]; changed: string[]; added: [string, StateRow][] } {
  return {
    removed: [...before.keys()].filter((k) => !after.has(k)),
    changed: [...before.keys()].filter(
      (k) => after.has(k) && after.get(k)?.print !== before.get(k)?.print,
    ),
    added: [...after.entries()].filter(([k]) => !before.has(k)),
  };
}

/** How one table's rows are compared: columns left out, and rows left out (SQL on alias `t`). */
export interface Compare {
  leaveOut?: readonly string[];
  /** A condition on `t` the compared rows meet (constant SQL). */
  where?: string;
}

/** The tenant's rows of `table` read with `q`: primary key to `md5` of the row as JSON. */
async function rowsOf(
  q: Query,
  table: string,
  key: string,
  tenantId: string,
  compare: Compare = {},
): Promise<Record<string, string>> {
  const [present] = await q(
    `select to_regclass(format('tenant.%I', $1::text)) is not null as present`,
    [table],
  );
  if (present?.present !== true) return {};
  const rows = await q(
    `select json_build_array(${key})::text as k, md5((to_jsonb(t) - $2::text[])::text) as h
       from tenant.${ident(table)} t
      where t.tenant_id = $1::uuid ${compare.where ? `and (${compare.where})` : ''}`,
    [tenantId, [...(compare.leaveOut ?? [])]],
  );
  return Object.fromEntries(rows.map((r) => [String(r.k), String(r.h)]));
}

/** The tenant's live rows of each table: per table, primary key to hash. */
export async function liveRows(
  tenantId: string,
  tables: Record<string, Compare>,
): Promise<Record<string, Record<string, string>>> {
  return onTenant(tenantId, async (q) => {
    const keys = new Map((await tenantTables(q)).map((t) => [t.name, t.key]));
    const out: Record<string, Record<string, string>> = {};
    for (const [table, compare] of Object.entries(tables)) {
      out[table] = await rowsOf(q, table, keys.get(table) ?? 't.tenant_id', tenantId, compare);
    }
    return out;
  });
}

/**
 * Settings made after the restore point stay in their empty form (`EMPTY_FORMS`,
 * docs/DECISIONS.md KR3-21). Takes them out of `live.module_settings`, `live.tax_entity_settings`,
 * `live.invoicing_settings` and `live.inventory_warehouses`, and fails for a row the snapshot does
 * not have that holds anything. Answers the module settings.
 */
export async function takeEmptySettings(
  tenantId: string,
  live: Record<string, Record<string, string>>,
  snap: Record<string, Record<string, string>>,
): Promise<string[]> {
  const rows = live.module_settings ?? {};
  const more = Object.keys(rows).filter((key) => snap.module_settings?.[key] === undefined);
  const empty = await onTenant(tenantId, async (q) =>
    (
      await q(
        `select json_build_array(tenant_id, module, key)::text as k from tenant.module_settings
          where tenant_id = $1::uuid and value is null and cleared_at is not null
            and updated_by is null`,
        [tenantId],
      )
    ).map((r) => String(r.k)),
  );
  expect(empty).toEqual(expect.arrayContaining(more));
  for (const key of more) delete rows[key];
  // The tax settings made after the point, of no pack; every other column at its default.
  const tax = live.tax_entity_settings ?? {};
  const moreTax = Object.keys(tax).filter((key) => snap.tax_entity_settings?.[key] === undefined);
  const emptyTax = await onTenant(tenantId, async (q) =>
    (
      await q(
        `select json_build_array(tenant_id, legal_entity_id)::text as k
           from tenant.tax_entity_settings
          where tenant_id = $1::uuid and pack_id = 'zz' and offered_codes is null
            and default_sales_code is null and default_purchase_code is null
            and exemption_options = '{}' and known_codes = '{}' and updated_by is null`,
        [tenantId],
      )
    ).map((r) => String(r.k)),
  );
  expect(emptyTax).toEqual(expect.arrayContaining(moreTax));
  for (const key of moreTax) delete tax[key];
  // The invoicing settings made after the point: every column at its default.
  const invoicing = live.invoicing_settings ?? {};
  const moreInvoicing = Object.keys(invoicing).filter(
    (key) => snap.invoicing_settings?.[key] === undefined,
  );
  const emptyInvoicing = await onTenant(tenantId, async (q) =>
    (
      await q(
        `select json_build_array(tenant_id, legal_entity_id)::text as k
           from tenant.invoicing_settings
          where tenant_id = $1::uuid and payment_terms_days = 30 and accounts = '[]' and not ocr
            and peppol_id = '' and print_page_id is null and email_page_id is null
            and sender_id = '' and footer = '{}' and updated_by is null`,
        [tenantId],
      )
    ).map((r) => String(r.k)),
  );
  expect(emptyInvoicing).toEqual(expect.arrayContaining(moreInvoicing));
  for (const key of moreInvoicing) delete invoicing[key];
  // The warehouses set up after the point, of no entity; every other column at its default.
  const stock = live.inventory_warehouses ?? {};
  const moreStock = Object.keys(stock).filter(
    (key) => snap.inventory_warehouses?.[key] === undefined,
  );
  const emptyStock = await onTenant(tenantId, async (q) =>
    (
      await q(
        `select json_build_array(tenant_id, org_unit_id)::text as k
           from tenant.inventory_warehouses
          where tenant_id = $1::uuid and legal_entity_id = '${WAREHOUSE_UNSET}'
            and not allow_negative and address = '' and updated_by is null`,
        [tenantId],
      )
    ).map((r) => String(r.k)),
  );
  expect(emptyStock).toEqual(expect.arrayContaining(moreStock));
  for (const key of moreStock) delete stock[key];
  return more;
}

/** The capture (of `captures`) that holds the tenant's database. */
export async function captureOf(tenantId: string, captures: readonly string[]): Promise<string> {
  const databaseId = await databaseOf(tenantId);
  const db = fakeSnapshotDatabases().find((d) => d.ids.includes(databaseId));
  const name = db ? captures.find((c) => c.endsWith(`_${db.dbTag}`)) : undefined;
  if (!name) throw new Error(`no capture of the database ${databaseId}`);
  return name;
}

/** The tenant's rows of each table in the capture, read as the engine reads a snapshot. */
export async function snapshotRows(
  tenantId: string,
  capture: string,
  tables: Record<string, Compare>,
): Promise<Record<string, Record<string, string>>> {
  const override = { database: capture };
  try {
    return await snapshotTenantDb(tenantId, override).read(async (tx) => {
      await tx.query(`select set_config('TimeZone', 'UTC', true)`);
      const q: Query = (text, params) => tx.query(text, params ?? []);
      const keys = new Map((await tenantTables(q)).map((t) => [t.name, t.key]));
      const out: Record<string, Record<string, string>> = {};
      for (const [table, compare] of Object.entries(tables)) {
        out[table] = await rowsOf(q, table, keys.get(table) ?? 't.tenant_id', tenantId, compare);
      }
      return out;
    });
  } finally {
    await closeSnapshot(override);
  }
}

/**
 * What a row needs beside its factory's columns to have a version a client can hold: a project whose
 * plan was saved once. A restore leaves a table alone in which nobody ever saved.
 */
const SAVED: Readonly<Record<string, JsonObject>> = { intake_projects: { version: 1 } };

/**
 * One new row of each table of the tenant from the row factories of `@erp/db`'s tests (with the
 * rows they depend on). A table keyed by the tenant alone that already has its row keeps it.
 */
export async function fillTables(tenantId: string, tables: readonly string[]): Promise<void> {
  await onTenant(tenantId, async (q) => {
    for (const table of tables) {
      const factory = tenantRows[table];
      if (!factory) throw new Error(`no row factory for ${table}`);
      const { row, parents = [] } = factory(tenantId);
      for (const p of [...parents, { table, row: { ...row, ...SAVED[table] } }]) {
        const { text, params } = insertSql(p.table, p.row);
        await q('savepoint fill');
        try {
          await q(text, params);
          await q('release savepoint fill');
        } catch (error) {
          if ((error as { code?: unknown }).code !== '23505') throw error;
          await q('rollback to savepoint fill');
        }
      }
    }
  });
}

/** The one hold `seedSchedule` writes. */
export const SEEDED_HOLD = {
  startsAt: new Date('2030-01-07T09:00:00Z'),
  endsAt: new Date('2030-01-07T09:30:00Z'),
} as const;

/** A bound schedule with one confirmed hold (`SEEDED_HOLD`), written directly; the hold's id. */
export async function seedSchedule(tenantId: string): Promise<string> {
  const bookingId = newId();
  await onTenant(tenantId, async (q) => {
    await q(
      `insert into tenant.schedule_settings (tenant_id, bindings)
       values ($1::uuid, jsonb_build_object('type', $2::text))`,
      [tenantId, newId()],
    );
    await q(
      `insert into tenant.schedule_holds
         (tenant_id, booking_id, type_id, starts_at, ends_at, state, source)
       values ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz, $5::timestamptz, 'confirmed',
         'manual')`,
      [
        tenantId,
        bookingId,
        newId(),
        SEEDED_HOLD.startsAt.toISOString(),
        SEEDED_HOLD.endsAt.toISOString(),
      ],
    );
  });
  return bookingId;
}

/** The backend of the transaction `q` runs in. */
export async function backendOf(q: Query): Promise<number> {
  const [row] = await q('select pg_backend_pid() as pid');
  return Number(row?.pid);
}

/**
 * Waits until a backend of the tenant's database waits for a lock the backend `holder` holds
 * (`pg_locks`, not granted); answers the waiting backend and the tables of schema `tenant` it has
 * written so far in its transaction.
 */
export async function waiterOf(
  tenantId: string,
  holder: number,
): Promise<{ pid: number; written: string[] }> {
  return withConn('migrator', await targetOf(tenantId), (conn) =>
    pollUntil(async () => {
      const [row] = await conn.query<{ pid: number; written: string[] }>(
        `select l.pid, array(
             select c.relname::text from pg_catalog.pg_locks w
               join pg_catalog.pg_class c on c.oid = w.relation
               join pg_catalog.pg_namespace n on n.oid = c.relnamespace
              where w.pid = l.pid and w.granted and w.mode = 'RowExclusiveLock'
                and n.nspname = 'tenant' and c.relkind in ('r', 'p')
              order by 1) as written
           from pg_catalog.pg_locks l
          where not l.granted and $1::int = any(pg_catalog.pg_blocking_pids(l.pid))
          limit 1`,
        [holder],
      );
      return row;
    }),
  );
}

/** The number of staged pages of the tenant (of one run when given). */
export async function stagePages(tenantId: string, runId?: string): Promise<number> {
  return onTenant(tenantId, async (q) => {
    const [row] = await q(
      `select count(*)::int as n from tenant.restore_stage
        where tenant_id = $1::uuid and ($2::uuid is null or run_id = $2::uuid)`,
      [tenantId, runId ?? null],
    );
    return Number(row?.n ?? 0);
  });
}

/** The details of the tenant's `tenant.restore.applied` entries of a run. */
export async function appliedEntries(tenantId: string, runId: string): Promise<unknown[]> {
  return onTenant(tenantId, async (q) =>
    (
      await q(
        `select a.detail from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.object_id = $2
            and a.action = 'tenant.restore.applied'`,
        [tenantId, runId],
      )
    ).map((r) => r.detail),
  );
}

/**
 * The restore tables whose rows carry a version a client saves with (docs/DECISIONS.md KR3-1).
 * Named here, not read from the catalog, so a table that drops out of the step is seen.
 */
export const VERSIONED = [
  'country_pack_entities',
  'import_schedules',
  'inbox_settings',
  'intake_projects',
  'inventory_warehouses',
  'invoicing_settings',
  'knowledge_images',
  'knowledge_items',
  'knowledge_playbook_overrides',
  'knowledge_profile',
  'knowledge_sources',
  'legal_entities',
  'module_settings',
  'org_units',
  'records',
  'records_v2',
  'rt_sample',
  'rt_stock_balance',
  'rt_stock_reorder',
  'schedule_settings',
  'tax_entity_settings',
  'tax_registrations',
  'user_groups',
];

/** Per table of `VERSIONED`, the greatest version of the tenant's rows and whether all have it. */
export async function versionsOf(
  tenantId: string,
): Promise<Record<string, { top: number; one: boolean }>> {
  return onTenant(tenantId, async (qq) => {
    const out: Record<string, { top: number; one: boolean }> = {};
    for (const table of VERSIONED) {
      const [row] = await qq(
        `select coalesce(max(version), 0)::int as top, count(distinct version)::int as n
           from tenant.${table} where tenant_id = $1::uuid`,
        [tenantId],
      );
      out[table] = { top: Number(row?.top), one: Number(row?.n) <= 1 };
    }
    return out;
  });
}

/**
 * KR3-2: after a swap every row of a versioned table has the one version its entry names, exactly
 * one above the greatest before it (these tenants' rows never had a greater one). The old record
 * table of a tenant in the split layout and the new one of any other keep the snapshot's versions.
 */
export async function expectRaised(
  tenantId: string,
  detail: JsonObject,
  before: Record<string, { top: number }>,
): Promise<void> {
  const layout = await getTenantDb(tenantId).read(async (tx) => tx.storage.records);
  const unread = layout === 'split' ? 'records' : 'records_v2';
  const raised = VERSIONED.filter((x) => x !== unread);
  const after = await versionsOf(tenantId);
  const given = detail.versions as Record<string, number>;
  expect(Object.keys(given).sort()).toEqual(raised);
  for (const table of raised) {
    expect([table, after[table], given[table]]).toEqual([
      table,
      { top: Number(before[table]?.top) + 1, one: true },
      Number(before[table]?.top) + 1,
    ]);
  }
}
