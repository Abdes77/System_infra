// K1, operations on one tenant (track T11F; docs/design/part-11.md 2.10 and section 5 "T11F";
// tenancy §1.7, §2.5): every way the track's work could let one tenant's data reach another, or
// let an app role delete or drop beyond its bounds. The cases are named `lifecycle: …`.
//
// Batch deletion (cases 1 to 3), on every tenant database of the run: rows are planted by plain
// SQL as the migrator with the tenant set (the forced policy binds it too) from the row factories
// of packages/db/test/tenant-rows.ts; the functions are called as erp_admin, the only role that
// may execute them, and as erp_client, which may not.
//
// The rest of design section 5 (cases 4 to 9, T11FS12):
//   4  the parts of `tenant_time`: neither app role detaches, drops, empties or unprotects one, and
//      no function they may execute does it for them. The owner run's refusal of a wrong count is
//      packages/db/test/lifecycle/archive-drop.slow.test.ts (a scratch database, `lifecycle:slow`).
//   5  the export of A, live and from a branch (the Neon stand-in), against the same rows of B in
//      every tenant table, the files, the object store, and the platform and sign-in rows.
//   6  keys and links of the ops store, at the store, at the route and at the two link procedures.
//   7  the retained files of a deleted tenant, and B's files, when both stores share one folder.
//   8  the tick on A's operations, and an archive run's copy: what they read (every tenant database
//      handle and every row it answers is watched) and what they change of B.
//   9  what the lifecycle procedures answer; complements no-record-data.test.ts of server-admin.
// A marker is a value only one tenant holds, planted in the same places of A and of B, so a case
// that finds A's where they belong shows that B's would have been seen.
import './faults.ts';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  AUDIT_TABLES,
  type DatedPartStatus,
  datedPartsStatus,
  type SqlRunner,
  type TenantReadTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startNeonMock } from '../../../../tools/neon-mock/server.mjs';
import { adminContract, procedurePaths } from '../../../api-contract-admin/src/index.ts';
import { DENIED } from '../../../db/test/contract/support.ts';
import {
  fingerprint,
  plantEveryTable,
  rowCounts,
  type TenantTable,
  tenantTables,
} from '../../../db/test/lifecycle/support.ts';
import type { StaffAuditEntry } from '../../../server-admin/src/audit.ts';
import {
  createArchiveRuns,
  createArchiveSlice,
  createRetainedExpiry,
} from '../../../server-admin/src/lifecycle/archive.ts';
import { createExportSource } from '../../../server-admin/src/lifecycle/branch.ts';
import { createDeleteRunner, deleteTenant } from '../../../server-admin/src/lifecycle/delete.ts';
import {
  createExportExpiry,
  createExportRunner,
  type ExportSource,
} from '../../../server-admin/src/lifecycle/export.ts';
import { createOperation } from '../../../server-admin/src/lifecycle/operations.ts';
import {
  createS3OpsStore,
  exportKey,
  OPS_LOCAL_PATH,
  type OpsStore,
  opsStore,
  retainedKey,
} from '../../../server-admin/src/lifecycle/ops-store.ts';
import {
  type LifecycleTickOptions,
  runLifecycleTick,
  runOperationInline,
} from '../../../server-admin/src/lifecycle/tick.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  plantAudit,
  plantDocument,
  plantDocumentFile,
  retainedLines,
  runToEnd,
  setStatus,
  stubStores,
} from '../../../server-admin/test/lifecycle/delete-support.ts';
import {
  type Archive,
  checkTables,
  exportedFile,
  readArchive,
  runExport,
} from '../../../server-admin/test/lifecycle/export-support.ts';
import { adminTestApp, useOwnWork } from '../../../server-admin/test/staff-tasks/beside.ts';
import {
  createLocalObjectStore,
  createS3Client,
  objectStore,
  signLinkToken,
} from '../../src/adapters/index.ts';

// The database handles the lifecycle code opens, wrapped (not replaced): while `watch.on`, each
// tenant handle and every row the tenant and platform handles answer are noted (case 8).
const watch = vi.hoisted(() => ({
  on: false,
  /** Rows answered by the handle of each tenant opened, as JSON text. */
  tenants: new Map<string, string[]>(),
  /** Rows answered by the platform handle, as JSON text. */
  platform: [] as string[],
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const noted = <T extends SqlRunner>(runner: T, into: string[]): T => ({
    ...runner,
    query: async (text: string, params?: readonly unknown[]) => {
      const rows = await runner.query(text, params);
      into.push(JSON.stringify(rows));
      return rows;
    },
  });
  return {
    ...real,
    getTenantDb(...args: Parameters<typeof real.getTenantDb>) {
      const db = real.getTenantDb(...args);
      if (!watch.on) return db;
      const into = watch.tenants.get(args[0]) ?? [];
      watch.tenants.set(args[0], into);
      return {
        ...db,
        read: <T>(fn: (tx: TenantReadTx) => Promise<T>) => db.read((tx) => fn(noted(tx, into))),
      };
    },
    authDb(...args: Parameters<typeof real.authDb>) {
      const db = real.authDb(...args);
      if (!watch.on) return db;
      return {
        ...noted(db, watch.platform),
        transaction: <T>(fn: (tx: SqlRunner) => Promise<T>) =>
          db.transaction((tx) => fn(noted(tx, watch.platform))),
      };
    },
  };
});

/** Runs `fn` with the handles watched; answers what they were asked for and answered. */
async function watched(fn: () => Promise<void>) {
  watch.tenants.clear();
  watch.platform.length = 0;
  watch.on = true;
  try {
    await fn();
  } finally {
    watch.on = false;
  }
  return { tenants: new Map(watch.tenants), platform: watch.platform.join('\n') };
}

const DBS = tenantDatabases();
const BATCH = 'select tenant_fn.purge_tenant_batch($1::uuid, $2::text, $3::int4) as n';
const ORDER = 'select t as name from tenant_fn.purge_order() t';

const a = newTenantId();
const b = newTenantId();
const c = newTenantId();
const tables = new Map<string, TenantTable[]>();
const planted = new Map<string, string[]>();

beforeAll(async () => {
  for (const { id, target } of DBS) {
    tables.set(id, await tenantTables(target));
    const [mine] = await Promise.all([
      plantEveryTable(target, a),
      plantEveryTable(target, b),
      plantEveryTable(target, c),
    ]);
    planted.set(id, mine);
  }
});

afterAll(async () => {
  for (const t of [a, b, c]) await purgeTenant(t);
  for (const { target } of DBS) {
    await withConn('migrator', target, (conn) =>
      conn.query('select hosting.set_state($1::uuid, null, null)', [a]),
    );
  }
}, 120_000);

/** The SQLSTATE and message a call failed with, or `accepted`, in a savepoint. */
async function outcome(conn: SqlRunner, text: string, params: readonly unknown[] = []) {
  await conn.query('savepoint attempt');
  try {
    await conn.query(text, params);
    await conn.query('release savepoint attempt');
    return 'accepted';
  } catch (error) {
    await conn.query('rollback to savepoint attempt');
    const e = error as { code?: string; message?: string };
    return `${e.code} ${e.message}`;
  }
}

describe('K1, the batch deletion of part 11 (T11F)', () => {
  it('lifecycle: purge_tenant_batch for tenant A, called until 0 on every table of purge_order, empties A and leaves every row of tenant B unchanged in every tenant table', async () => {
    for (const { id, target } of DBS) {
      const all = tables.get(id) ?? [];
      const names = all.map((t) => t.name);
      expect(planted.get(id)?.length, `${id}: tables planted`).toBeGreaterThan(0);
      const theirs = await fingerprint(target, b, all);
      const theirCounts = await rowCounts(target, b, names);
      // B has a row in every table a factory plants.
      expect(
        (planted.get(id) ?? []).filter((t) => (theirCounts[t] ?? 0) < 1),
        `${id}: tables without a row of B`,
      ).toEqual([]);
      const before = await rowCounts(target, a, names);
      const calls = await withConn('admin', target, async (conn) => {
        // Only a tenant that a deletion closed in this database: A is not yet, B never is.
        await expect(conn.query(BATCH, [a, 'records', 1])).rejects.toThrow(
          'not_closed_for_deletion',
        );
        await conn.query('select tenant_fn.close_tenant_writes($1::uuid)', [a]);
        await expect(conn.query(BATCH, [b, 'records', 1])).rejects.toThrow(
          'not_closed_for_deletion',
        );
        const order = (await conn.query<{ name: string }>(ORDER)).map((r) => r.name);
        const deleted: Record<string, number> = {};
        for (const table of order) {
          deleted[table] = 0;
          for (;;) {
            const [row] = await conn.query<{ n: number }>(BATCH, [a, table, 1]);
            const n = Number(row?.n);
            expect(n, `${id}: ${table}`).toBeLessThanOrEqual(1);
            if (n === 0) break;
            deleted[table] += n;
          }
        }
        return { order, deleted };
      });
      expect([...calls.order].sort(), id).toEqual([...names].sort());
      expect(calls.deleted, `${id}: rows deleted per table`).toEqual(before);
      const left = await rowCounts(target, a, names);
      expect(
        Object.entries(left).filter(([, n]) => n !== 0),
        `${id}: rows of A left`,
      ).toEqual([]);
      expect(await fingerprint(target, b, all), `${id}: rows of B`).toEqual(theirs);
    }
  });

  it('lifecycle: purge_tenant_batch refuses platform.tenants, pg_class, "records", tenant.records, a;b, a.b and a name with a quote with P0001 invalid_table before deleting anything', async () => {
    const refused = [
      'platform.tenants',
      'pg_class',
      '"records"',
      'tenant.records',
      'a;b',
      'a.b',
      `records'`,
      'records"',
    ];
    for (const { id, target } of DBS) {
      const all = tables.get(id) ?? [];
      const before = await fingerprint(target, c, all);
      expect(before.length, `${id}: rows of C`).toBeGreaterThan(0);
      const seen = await withConn('admin', target, async (conn) => {
        await conn.query('begin');
        const out: Record<string, string> = {};
        for (const name of refused) out[name] = await outcome(conn, BATCH, [c, name, 10_000]);
        await conn.query('commit');
        return out;
      });
      expect(seen, id).toEqual(Object.fromEntries(refused.map((n) => [n, 'P0001 invalid_table'])));
      expect(await fingerprint(target, c, all), `${id}: rows of C`).toEqual(before);
    }
  });

  it('lifecycle: erp_client gets 42501 for purge_order and purge_tenant_batch', async () => {
    for (const { id, target } of DBS) {
      const seen = await withConn('client', target, async (conn) => {
        await conn.query('begin');
        const order = await outcome(conn, ORDER);
        const batch = await outcome(conn, BATCH, [c, 'records', 1]);
        await conn.query('rollback');
        return [order, batch].map((o) => o.split(' ')[0]);
      });
      expect(seen, id).toEqual([DENIED, DENIED]);
    }
  });
});

// ---- cases 4 to 9 (T11FS12) ----

interface Subject {
  id: string;
  subdomain: string;
  /** Lower-case letters and digits, in no row of another tenant. */
  marker: string;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The database id of this file's archive run, which no other file's tick has configured. */
const RUN_DATABASE = `k1_t11f_${newId().replaceAll('-', '').slice(-10)}`;
const CURSOR_PREFIX = `k1_t11f${newId().replaceAll('-', '').slice(-10)}`;
const month = (k: number): Date => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1));
};

const platform = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

const written: StaffAuditEntry[] = [];
// In the shared database of the run, whose every tenant database the cases go over (`DBS`). Its staff member
// is written there, for the runner of the staff tasks behind the two links asks for the role.
const staff = adminTestApp({
  session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
  audit: async (entry) => void written.push(entry),
});

/** The folder both stores of this file share: only their key prefixes keep them apart. */
let folder = '';
let otherFolder = '';
/** A and B with a row in every table; the others are small and end closed or deleted. */
let A: Subject;
let B: Subject;
let kept: Subject;
let ticked: Subject;
let posted: Subject;
/** One tenant for each case on the lifecycle procedures: each runs alone and does one long job. */
let halted: Subject;
let asked: Subject;
let removed: Subject;
let mainTables: TenantTable[] = [];
/** What an export of A must not hold: B's id, name, addresses, marker and the ids of its rows. */
let ofB: string[] = [];

const store = (): OpsStore => {
  const active = opsStore();
  if (!active) throw new Error('no ops store');
  return active;
};
const bytesOf = (text: string): Uint8Array => new Uint8Array(Buffer.from(text));

/** The marker of the tenant in record values, an address, file bytes and names, and audit rows. */
async function plantRecords(t: Subject): Promise<void> {
  const objectId = newId();
  await inTenant(t.id, async (q) => {
    const value = JSON.stringify({ note: `value ${t.marker}` });
    for (const table of ['records', 'records_v2']) {
      await q(
        `insert into tenant.${table} (tenant_id, id, type_id, data)
         values ($1::uuid, $2::uuid, $3::uuid, $4::text::jsonb)`,
        [t.id, newId(), newId(), value],
      );
    }
    for (const n of [1, 2]) {
      await q(
        `insert into tenant.inbox_identity_keys (tenant_id, kind, value, identity_id)
         values ($1::uuid, 'email', $2, $3::uuid)`,
        [t.id, `${n}.${t.marker}@example.test`, newId()],
      );
    }
    for (const table of ['audit_log', 'audit_log_v2']) {
      await q(
        `insert into tenant.${table} (tenant_id, id, action, object_kind, object_id, detail)
         values ($1::uuid, $2::uuid, 'k1.lifecycle', 'test', $2::text, $3::text::jsonb)`,
        [t.id, newId(), value],
      );
    }
    await q(
      `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
       values ($1::uuid, $2::uuid, 'test', 'text/plain', 4, $3)`,
      [t.id, newId(), Buffer.from(`file ${t.marker}`)],
    );
    await q(
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
       values ($1::uuid, $2::uuid, 'attachment', $3, 'text/plain', 4, 'clean')`,
      [t.id, objectId, `${t.marker}.txt`],
    );
  });
  await storeObject(t, objectId);
}

const storeObject = (t: Subject, fileId: string) =>
  objectStore()?.write({
    tenantId: t.id,
    fileId,
    contentType: 'text/plain',
    bytes: bytesOf(`object ${t.marker}`),
  });

/** The marker in every platform and sign-in row an export holds; `both` is also a member. */
async function plantPlatform(t: Subject, both: string): Promise<void> {
  const person = newId();
  await withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    await c.query('update platform.tenants set name = $2 where id = $1::uuid', [
      t.id,
      `Org ${t.marker}`,
    ]);
    await c.query('update auth.organization set name = $2 where id = $1::uuid', [
      t.id,
      `Org ${t.marker}`,
    ]);
    await c.query(`insert into auth."user" (id, name, email) values ($1::uuid, $2, $3)`, [
      person,
      `Person ${t.marker}`,
      `person.${t.marker}@example.test`,
    ]);
    for (const user of [person, both]) {
      await c.query(
        `insert into auth.member (id, organization_id, user_id, role, created_at)
         values ($1::uuid, $2::uuid, $3::uuid, 'member', now())`,
        [newId(), t.id, user],
      );
    }
    await c.query(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '2 days', $4::uuid)`,
      [newId(), t.id, `invited.${t.marker}@example.test`, person],
    );
    await c.query(
      `insert into auth.subscription (id, plan, reference_id, stripe_customer_id, status)
       values ($1::uuid, 'standard', $2::uuid, $3, 'canceled')`,
      [newId(), t.id, `cus_${t.marker}`],
    );
    await c.query(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
       values ($2, $1::uuid, 'custom', 'pending')`,
      [t.id, `${t.marker}.example.test`],
    );
    await c.query(
      `insert into platform.portal_domains (hostname, tenant_id, status)
       values ($2, $1::uuid, 'pending')`,
      [t.id, `portal.${t.marker}.example.test`],
    );
    await c.query(
      `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status)
       values ($2, $1::uuid, $3::uuid, 'custom', 'pending')`,
      [t.id, `site.${t.marker}.example.test`, newId()],
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, jsonb_build_object($2::text, true))
       on conflict (tenant_id) do update set features = excluded.features`,
      [t.id, t.marker],
    );
    await c.query(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)
       on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [t.id, person],
    );
    await c.query(
      `insert into platform.usage_daily (tenant_id, day, metric, value)
       values ($1::uuid, '2020-01-01', $2, 1)`,
      [t.id, t.marker],
    );
    await c.query('commit');
  });
}

const UUIDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const rowsOf = (t: Subject) => fingerprint('tenant', t.id, mainTables);

/** Every platform and sign-in row that names the tenant, as `<table> <xmin> <row>`, sorted. */
async function platformRowsOf(t: Subject): Promise<string[]> {
  const columns = await platform<{ name: string; col: string }>(
    `select format('%I.%I', n.nspname, c.relname) as name, format('%I', a.attname) as col
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname in ('platform', 'auth') and c.relkind in ('r', 'p')
        and a.atttypid = 'uuid'::regtype
        and (a.attname in ('tenant_id', 'organization_id', 'reference_id', 'active_organization_id')
             or (a.attname = 'id' and c.relname in ('tenants', 'organization')))`,
  );
  expect(columns.length).toBeGreaterThan(20);
  const rows = await platform<{ line: string }>(
    columns
      .map(
        ({ name, col }) =>
          `select '${name} ' || t.xmin::text || ' ' || t::text as line
             from ${name} t where t.${col} = $1::uuid`,
      )
      .join(' union '),
    [t.id],
  );
  return rows.map((r) => r.line).sort();
}

/** Every file of the shared folder under a prefix of the tenant: its path and its bytes. */
function filesOf(t: Subject): Record<string, string> {
  const out: Record<string, string> = {};
  for (const top of ['t', 'retained', 'exports']) {
    let names: string[] = [];
    try {
      names = readdirSync(join(folder, top, t.id), { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => join(f.parentPath, f.name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    for (const name of names) {
      out[name.slice(folder.length + 1)] = readFileSync(name).toString('base64');
    }
  }
  return out;
}

/** A retained file of the tenant with its marker, registered; answers its key and row id. */
async function plantRetained(
  t: Subject,
  name: string,
  kind = 'audit',
): Promise<{ id: string; key: string }> {
  const id = newId();
  const key = retainedKey(t.id, kind, name);
  await store().put(key, gzipSync(`{"note":"retained ${t.marker}"}\n`));
  await registerRetained(id, t.id, key, undefined, kind);
  return { id, key };
}

const registerRetained = (
  id: string,
  tenantId: string,
  key: string,
  expires = '2099-01-01',
  kind = 'audit',
) =>
  platform(
    `insert into platform.retained_archives
       (id, tenant_id, kind, source, object_key, period_from, period_to, rows, bytes, sha256,
        expires_at)
     values ($1::uuid, $2::uuid, $5, 'archive', $3, '2020-01-01T00:00:00Z',
             '2020-02-01T00:00:00Z', 1, 1, 'x', $4::timestamptz)`,
    [id, tenantId, key, expires, kind],
  );

/** An export file of the tenant with its marker; answers its key. */
async function plantExport(t: Subject): Promise<string> {
  const key = exportKey(t.id, newId());
  await store().put(key, gzipSync(`export ${t.marker}`));
  return key;
}

beforeAll(async () => {
  const stubbed = stubStores();
  folder = stubbed.objectsDir;
  otherFolder = stubbed.opsDir;
  vi.stubEnv('OPS_DIR', folder);
  // Without a key every export of this file reads the live database, but for the branch case.
  for (const name of ['NEON_API_KEY', 'NEON_PROJECT_ID']) vi.stubEnv(name, '');
  await platform(
    `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
  );
  mainTables = await tenantTables('tenant');
  const subject = async (label: string, state: 'active' | 'closed'): Promise<Subject> => {
    const t = await newTenant(label, state);
    return {
      id: t.tenantId,
      subdomain: t.subdomain,
      marker: `zq${randomUUID().replaceAll('-', '').slice(0, 16)}`,
    };
  };
  [A, B, kept, ticked, posted, halted, asked, removed] = await Promise.all([
    subject('k1la', 'active'),
    subject('k1lb', 'active'),
    subject('k1lk', 'closed'),
    subject('k1lt', 'closed'),
    subject('k1lp', 'closed'),
    subject('k1lh', 'active'),
    subject('k1lq', 'active'),
    subject('k1ld', 'active'),
  ]);
  const both = newId();
  await platform(`insert into auth."user" (id, name, email) values ($1::uuid, 'Both', $2)`, [
    both,
    `both.${newId()}@example.test`,
  ]);
  for (const t of [A, B]) {
    await plantEveryTable('tenant', t.id);
    await plantPlatform(t, both);
  }
  for (const t of [A, B, kept, ticked, posted, halted, asked, removed]) await plantRecords(t);
  const idsIn = async (t: Subject) => new Set((await rowsOf(t)).join('\n').match(UUIDS) ?? []);
  const [inA, inB] = [await idsIn(A), await idsIn(B)];
  ofB = [B.subdomain, B.marker, ...[...inB].filter((id) => !inA.has(id))];
  expect(ofB).toContain(B.id);
  expect(ofB.length).toBeGreaterThan(50);
}, 60_000);

afterAll(async () => {
  const ids = [A, B, kept, ticked, posted, halted, asked, removed].filter(Boolean).map((t) => t.id);
  for (const id of ids) await deleteTenant(id, undefined, { cancelSubscriptions: false });
  for (const table of ['tenant_operations', 'retained_archives', 'deletion_certificates']) {
    await platform(`delete from platform.${table} where tenant_id = any($1::uuid[])`, [ids]);
  }
  await platform('delete from platform.archive_runs where database_id = $1', [RUN_DATABASE]);
  await platform('delete from platform.job_cursors where name like $1', [`${CURSOR_PREFIX}.%`]);
  vi.unstubAllEnvs();
  for (const dir of [folder, otherFolder].filter(Boolean)) {
    rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);

const PARTS = `
  select c.oid::regclass::text as part, p.oid::regclass::text as parent,
         c.relrowsecurity as enabled, c.relforcerowsecurity as forced,
         array(select polname::text from pg_policy where polrelid = c.oid order by 1) as policies
    from pg_inherits i
    join pg_class c on c.oid = i.inhrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_class p on p.oid = i.inhparent
   where n.nspname = 'tenant_time' and c.relkind = 'r' order by 1`;
type Part = {
  part: string;
  parent: string;
  enabled: boolean;
  forced: boolean;
  policies: string[];
};

describe('K1, the parts of tenant_time (T11F)', () => {
  it('lifecycle: neither erp_client nor erp_admin can detach, drop, empty or switch off the forced security of a part of tenant_time, by a statement or by a function', async () => {
    for (const { id, target } of DBS) {
      const read = () => withConn('migrator', target, (c) => c.query<Part>(PARTS));
      const before = await read();
      expect(new Set(before.map((p) => p.parent)), id).toEqual(
        new Set(['tenant.audit_log_v2', 'tenant.outbox_v2']),
      );
      for (const p of before) {
        expect({ on: p.enabled, forced: p.forced, policies: p.policies }, p.part).toEqual({
          on: true,
          forced: true,
          policies: ['tenant_isolation'],
        });
      }
      for (const role of ['client', 'admin'] as const) {
        const accepted = await withConn(role, target, async (conn) => {
          await conn.query('begin');
          const out: string[] = [];
          const attempt = async (text: string) => {
            const seen = await outcome(conn, text);
            if (seen.split(' ')[0] !== DENIED) out.push(`${text}: ${seen}`);
          };
          for (const { part, parent } of before) {
            await attempt(`alter table ${parent} detach partition ${part}`);
            await attempt(`drop table ${part}`);
            await attempt(`drop table ${part} cascade`);
            await attempt(`truncate ${part}`);
            await attempt(`delete from ${part}`);
            await attempt(`alter table ${part} no force row level security`);
            await attempt(`alter table ${part} disable row level security`);
            await attempt(`drop policy tenant_isolation on ${part}`);
            await attempt(`alter policy tenant_isolation on ${part} using (true)`);
            await attempt(`alter table ${part} owner to current_user`);
          }
          for (const parent of new Set(before.map((p) => p.parent))) {
            await attempt(`alter table ${parent} no force row level security`);
            await attempt(`drop table ${parent}`);
          }
          await attempt('drop schema tenant_time cascade');
          await conn.query('rollback');
          return out;
        });
        expect(accepted, `${id}: ${role}`).toEqual([]);
      }
      // No function does it for them: the archive drop is the owner run only. The one function
      // they may execute that empties a table is `feed.expire()`, for old days of the change feed
      // (schema `feed_part`, changes.test.ts).
      const functions = await withConn('migrator', target, (c) =>
        c.query(
          `select p.oid::regprocedure::text as fn, r.rolname::text as role
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             cross join pg_roles r
            where r.rolname in ('erp_client', 'erp_admin')
              and n.nspname not in ('pg_catalog', 'information_schema')
              and has_function_privilege(r.oid, p.oid, 'execute')
              and (p.proname = 'dated_part_drop' or (p.prosecdef and p.prosrc
                     ~* '(detach\\s+partition|drop\\s+table|truncate|row\\s+level\\s+security)'))
            order by 1, 2`,
        ),
      );
      expect(functions, id).toEqual([
        { fn: 'feed.expire()', role: 'erp_admin' },
        { fn: 'feed.expire()', role: 'erp_client' },
      ]);
      const after = new Map((await read()).map((p) => [p.part, p]));
      for (const p of before) expect(after.get(p.part), p.part).toEqual(p);
    }
  });
});

/** Exports A through `source` and checks its file: A's markers in place, nothing of B. */
async function exportOfA(snapshot: 'live' | 'branch', source?: ExportSource): Promise<void> {
  const start = new Date();
  const op = await createOperation(A.id, 'export', { notBefore: start });
  const ran = await runExport(op.id, {
    runner: createExportRunner(source ? { source } : {}),
    start,
  });
  expect(ran.state, JSON.stringify((await operationRow(op.id))?.error_code)).toBe('done');
  const archive: Archive = readArchive(await exportedFile(op.id, store()));
  await checkTables(archive, A.id, 10_000, snapshot);

  // A's marker is in every kind of entry, so B's would be seen there.
  // `tenant/<table>/00001.jsonl` counts as `tenant/<table>`, `files/<id>` as `files`.
  const placeOf = (name: string) =>
    name.startsWith('tenant/')
      ? name.split('/').slice(0, 2).join('/')
      : name.replace(/^(files|file_objects)\/.*$/, '$1');
  const places = new Set(
    [...archive.entries].filter(([, b]) => b.includes(A.marker)).map(([name]) => placeOf(name)),
  );
  expect([...places]).toEqual(
    expect.arrayContaining([
      'tenant/audit_log',
      'tenant/audit_log_v2',
      'tenant/file_objects',
      'tenant/inbox_identity_keys',
      'files',
      'file_objects',
      'platform/tenants.jsonl',
      'platform/tenant_domains.jsonl',
      'platform/portal_domains.jsonl',
      'platform/site_domains.jsonl',
      'platform/tenant_overrides.jsonl',
      'platform/usage_daily.jsonl',
      'auth/organization.jsonl',
      'auth/members.jsonl',
      'auth/invitations.jsonl',
      'auth/subscriptions.jsonl',
    ]),
  );
  // The table of the run's record layout.
  expect([...places].filter((n) => /^tenant\/records(_v2)?$/.test(n))).toHaveLength(1);
  const whole = Buffer.concat([...archive.entries].flatMap(([n, b]) => [Buffer.from(n), b]));
  expect(ofB.filter((value) => whole.includes(value))).toEqual([]);
}

describe('K1, the export of one tenant (T11F)', () => {
  it('lifecycle: the live export of A holds no marker, id or address of B: records, files, file objects, audit rows, platform and sign-in rows', async () => {
    await exportOfA('live');
  });

  it('lifecycle: the export of A from a branch (the Neon stand-in) holds no marker, id or address of B either', async () => {
    const neon = await startNeonMock({ port: 0 });
    vi.stubEnv('NEON_API_KEY', 'k1-lifecycle-key');
    vi.stubEnv('NEON_API_URL', neon.apiUrl);
    vi.stubEnv('NEON_PROJECT_ID', 'k1-lifecycle-project');
    try {
      await exportOfA('branch', createExportSource({ sleep: async () => undefined, pollMs: 1 }));
    } finally {
      for (const name of ['NEON_API_KEY', 'NEON_API_URL', 'NEON_PROJECT_ID']) vi.stubEnv(name, '');
      await neon.close();
    }
  });
});

describe('K1, the keys and links of the ops store (T11F)', () => {
  it('lifecycle: a key of A is never signed, read or written as one under the prefix of B, in either store', async () => {
    const [op, theirs] = [newId(), await plantExport(B)];
    const s3 = createS3OpsStore({
      bucket: 'k1-ops',
      client: createS3Client({
        region: 'eu-central-1',
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      }),
      now: () => new Date('2026-12-22T09:00:00Z'),
    });
    const tricks = [
      `exports/${A.id}/../${B.id}/${op}.tar.gz`,
      `exports/${A.id}/../../${theirs}`,
      `exports/${A.id}/..%2F${B.id}%2F${op}.tar.gz`,
      `exports/${A.id}//${theirs}`,
      `exports/${A.id}/${op}.tar.gz\n${theirs}`,
      `retained/${A.id}/audit/../../${B.id}/audit/2020-01.jsonl.gz`,
      `retained/${A.id}/../${B.id}/audit/2020-01.jsonl.gz`,
      `./${theirs}`,
      `/${theirs}`,
      `t/${B.id}/${op}`,
    ];
    for (const s of [store(), s3]) {
      for (const key of tricks) {
        for (const use of [
          () => s.signGet(key, 'a.tar.gz'),
          () => s.read(key),
          () => s.stat(key),
          () => s.put(key, bytesOf('x')),
          () => s.remove(key),
        ]) {
          await expect((async () => use())(), key).rejects.toBeInstanceOf(TypeError);
        }
      }
    }
    for (const tenant of [`${A.id}/../${B.id}`, `../exports/${B.id}`]) {
      expect(() => exportKey(tenant, op)).toThrow(TypeError);
      expect(() => retainedKey(tenant, 'audit', '2020-01')).toThrow(TypeError);
      await expect(store().removeExports(tenant)).rejects.toBeInstanceOf(TypeError);
    }
    // The signature of A's link is not the one B's key would need.
    const [forA, forB] = await Promise.all(
      [exportKey(A.id, op), theirs].map(async (key) => {
        const url = new URL((await s3.signGet(key, 'x.tar.gz')).url);
        expect(url.pathname).toBe(`/${key}`);
        return url.searchParams.get('X-Amz-Signature');
      }),
    );
    expect(forA).toMatch(/^[0-9a-f]{64}$/);
    expect(forA).not.toBe(forB);
  });

  it('lifecycle: a link token of one key opens neither another key of A nor an export or a retained file of B', async () => {
    const mine = await plantExport(A);
    const targets = [
      await plantExport(A),
      (await plantRetained(A, '2020-01-token')).key,
      await plantExport(B),
      (await plantRetained(B, '2020-01-token')).key,
    ];
    const link = await store().signGet(mine, 'a.tar.gz');
    const token = link.url.slice(OPS_LOCAL_PATH.length);
    const [payload = '', mac = ''] = token.split('.');
    const facts = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    expect(facts.k).toBe(mine);
    const opened = await staff.get(link.url);
    expect(opened.status).toBe(200);
    expect(gunzipSync(Buffer.from(await opened.arrayBuffer())).toString()).toBe(
      `export ${A.marker}`,
    );
    const secret = 'k1-lifecycle-ops-secret';
    vi.stubEnv('OPS_SIGNING_SECRET', secret);
    try {
      for (const k of targets) {
        const forged = Buffer.from(JSON.stringify({ ...facts, k })).toString('base64url');
        const theirOwn = (await store().signGet(k, 'a.tar.gz')).url.slice(OPS_LOCAL_PATH.length);
        expect((await staff.get(`${OPS_LOCAL_PATH}${theirOwn}`)).status, 'its own link').toBe(200);
        for (const attempt of [
          // A's signature on another key, and another link's signature on A's.
          `${forged}.${mac}`,
          `${payload}.${theirOwn.split('.')[1]}`,
          // Signed with another secret, or for the files store.
          signLinkToken('another secret', 'erp-ops-local.v1', { ...facts, k }),
          signLinkToken(secret, 'erp-files-local.v1', { ...facts, k }),
        ]) {
          expect((await staff.get(`${OPS_LOCAL_PATH}${attempt}`)).status, k).toBe(404);
        }
      }
    } finally {
      vi.stubEnv('OPS_SIGNING_SECRET', '');
    }
  });

  it('lifecycle: an export or a retained file noted for A under a key of B is neither linked nor removed', async () => {
    const theirExport = await plantExport(B);
    const theirRetained = retainedKey(B.id, 'audit', '2020-01-noted');
    await store().put(theirRetained, gzipSync(`{"note":"${B.marker}"}\n`));
    const [operationId, archiveId] = [newId(), newId()];
    await platform(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, finished_at, result)
       values ($1::uuid, $2::uuid, 'export', 'done', now() - interval '30 days', $3::text::jsonb)`,
      [operationId, A.id, JSON.stringify({ key: theirExport, bytes: 1, fileName: 'a.tar.gz' })],
    );
    await registerRetained(archiveId, A.id, theirRetained, '2021-01-01');
    const before = filesOf(B);
    expect(Object.keys(before)).toEqual(expect.arrayContaining([theirExport, theirRetained]));

    const links = [
      await staff.call('lifecycle.exportLink', { operationId }),
      await staff.call('lifecycle.archiveLink', { archiveId }),
    ];
    expect(links.map((l) => l.status)).toEqual([404, 404]);
    expect(JSON.stringify(links)).not.toContain(OPS_LOCAL_PATH);
    const ctx = {
      now: new Date(),
      left: () => 60_000,
      cursorPrefix: CURSOR_PREFIX,
      tenantIds: [A.id],
    };
    expect(await createExportExpiry()(ctx)).toMatchObject({ units: 1 });
    expect(await createRetainedExpiry()(ctx)).toMatchObject({ units: 1 });
    expect(filesOf(B)).toEqual(before);
  });

  it('lifecycle: an export noted for A under the key of a retained file or of another export of A, and a retained file noted under an export key, are neither linked nor removed', async () => {
    const [operationA, operationB, archiveId] = [newId(), newId(), newId()];
    const retained = retainedKey(A.id, 'audit', '2020-01-kinds');
    await store().put(retained, gzipSync(`{"note":"${A.marker}"}\n`));
    const [otherExport, noted] = [await plantExport(A), await plantExport(A)];
    for (const [id, key] of [
      [operationA, retained],
      [operationB, otherExport],
    ]) {
      await platform(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, finished_at, result)
         values ($1::uuid, $2::uuid, 'export', 'done', now() - interval '30 days', $3::text::jsonb)`,
        [id, A.id, JSON.stringify({ key, bytes: 1, fileName: 'a.tar.gz' })],
      );
    }
    await registerRetained(archiveId, A.id, noted, '2021-01-01');
    const before = filesOf(A);
    expect(Object.keys(before)).toEqual(expect.arrayContaining([retained, otherExport, noted]));

    const links = [
      await staff.call('lifecycle.exportLink', { operationId: operationA }),
      await staff.call('lifecycle.exportLink', { operationId: operationB }),
      await staff.call('lifecycle.archiveLink', { archiveId }),
    ];
    expect(links.map((l) => l.status)).toEqual([404, 404, 404]);
    const ctx = {
      now: new Date(),
      left: () => 60_000,
      cursorPrefix: CURSOR_PREFIX,
      tenantIds: [A.id],
    };
    expect(await createExportExpiry()(ctx)).toMatchObject({ units: 2 });
    expect(await createRetainedExpiry()(ctx)).toMatchObject({ units: 1 });
    expect(filesOf(A)).toEqual(before);
  });
});

describe('K1, the files of a deleted tenant (T11F)', () => {
  it('lifecycle: a retained file of a deleted tenant survives removeTenant and the objects phase, and no file or row of B changes', async () => {
    const archived = await plantRetained(kept, '2020-01-archive');
    const exported = await plantExport(kept);
    await plantRetained(B, '2020-01-archive');
    await plantExport(B);
    const theirs = { files: filesOf(B), rows: await rowsOf(B), platform: await platformRowsOf(B) };
    expect(new Set(Object.keys(theirs.files).map((n) => n.split('/')[0]))).toEqual(
      new Set(['t', 'retained', 'exports']),
    );
    const under = (top: string) => Object.keys(filesOf(kept)).filter((n) => n.startsWith(top));
    const survivor = filesOf(kept)[archived.key];

    // The object store alone, on the folder it shares with the ops store.
    expect(under('t/').length).toBeGreaterThan(0);
    await objectStore()?.removeTenant(kept.id);
    expect(under('t/')).toEqual([]);
    expect(filesOf(kept)).toEqual({
      [archived.key]: survivor,
      [exported]: expect.any(String),
    });

    // The whole deletion, looked at right after its objects phase; an audit row of two hours ago
    // is kept by the phase before it.
    await plantAudit(kept.id, [
      { table: 'audit_log', id: newId(), at: new Date(Date.now() - 2 * HOUR).toISOString() },
    ]);
    await storeObject(kept, newId());
    let afterObjects: string[] = [];
    const op = await createOperation(kept.id, 'delete');
    const { state } = await runToEnd(op.id, {
      runner: createDeleteRunner({
        onlyTables: ['file_objects'],
        afterPhase: (next) => {
          if (next === 'purge') afterObjects = Object.keys(filesOf(kept));
        },
      }),
    });
    expect(state).toBe('done');
    expect(afterObjects).toContain(archived.key);
    expect(afterObjects.length).toBeGreaterThan(1);
    expect(afterObjects.filter((n) => !n.startsWith(`retained/${kept.id}/`))).toEqual([]);

    const left = filesOf(kept);
    expect(left[archived.key]).toBe(survivor);
    expect(Object.keys(left)).toEqual(expect.arrayContaining(afterObjects));
    const notes: string[] = [];
    for (const key of Object.keys(left)) notes.push(JSON.stringify(await retainedLines(key)));
    expect(notes.join('\n')).toContain(`value ${kept.marker}`);
    const [row] = await platform<{ removed: boolean }>(
      'select removed_at is not null as removed from platform.retained_archives where id = $1',
      [archived.id],
    );
    expect(row?.removed).toBe(false);
    expect(
      Object.values(
        await rowCounts(
          'tenant',
          kept.id,
          mainTables.map((t) => t.name),
        ),
      ),
    ).toEqual(mainTables.map(() => 0));

    expect(filesOf(B)).toEqual(theirs.files);
    expect(await rowsOf(B)).toEqual(theirs.rows);
    expect(await platformRowsOf(B)).toEqual(theirs.platform);
  });

  it("lifecycle: a deletion that keeps posted documents, a lost file given up, writes nothing of B and leaves B's kept files of both kinds alone; erp_client reads neither kind", async () => {
    const t = posted;
    const objects = { objectsDir: folder, objects: createLocalObjectStore(folder) };
    /** Two posted documents of a tenant with a file each that holds its marker; the paths of the files. */
    const plant = async (of: Subject) => {
      const paths: string[] = [];
      for (const day of ['02', '03']) {
        const id = await plantDocument(of.id, `2026-03-${day}T00:00:00Z`);
        const file = [of.id, id, 'pdf', `%PDF ${of.marker}`] as const;
        paths.push((await plantDocumentFile(objects, ...file)).path);
      }
      return paths;
    };
    const [lost = ''] = await plant(t);
    rmSync(lost);
    await plant(B);
    for (const kind of ['documents', 'documentfiles']) await plantRetained(B, '2026-03-rt', kind);
    const theirs = { files: filesOf(B), rows: await rowsOf(B), platform: await platformRowsOf(B) };

    const op = await createOperation(t.id, 'delete', {
      requestedBy: newId(),
      acceptLostFiles: { reason: 'lost for good', files: 1, by: null },
    });
    const runner = createDeleteRunner({ cancelSubscriptions: false });
    expect((await runToEnd(op.id, { runner })).state).toBe('done');

    const ofBoth = Object.entries(filesOf(t)).filter(([key]) => /\/document(s|files)\//.test(key));
    expect(ofBoth.map(([key]) => key.split('/')[2]).sort()).toEqual(['documentfiles', 'documents']);
    const text = ofBoth.map(([, bytes]) => gunzipSync(Buffer.from(bytes, 'base64')).toString());
    expect(text.join('\n')).toContain(t.marker);
    expect(text.join('\n')).toContain('pdf.missing.json');
    for (const theirOwn of [B.id, B.marker]) expect(text.join('\n')).not.toContain(theirOwn);

    expect(filesOf(B)).toEqual(theirs.files);
    expect(await rowsOf(B)).toEqual(theirs.rows);
    expect(await platformRowsOf(B)).toEqual(theirs.platform);

    const seen = await withConn('client', 'platform', async (conn) => {
      await conn.query('begin');
      const out: string[] = [];
      for (const kind of ['documents', 'documentfiles']) {
        for (const whose of [t, B]) {
          const read =
            'select 1 from platform.retained_archives where tenant_id = $1 and kind = $2';
          out.push(await outcome(conn, read, [whose.id, kind]));
        }
      }
      await conn.query('rollback');
      return out.map((o) => o.split(' ')[0]);
    });
    expect(seen).toEqual([DENIED, DENIED, DENIED, DENIED]);
  });
});

/** One tick for `tenantIds` with these parts only. */
const tick = (now: Date, seams: LifecycleTickOptions['seams']) =>
  runLifecycleTick({ budgetMs: 20_000, now, seams: { cursorPrefix: CURSOR_PREFIX, ...seams } });

describe('K1, the lifecycle tick (T11F)', () => {
  it('lifecycle: the tick working on the export and the deletion of A opens no tenant database for B, is answered no row of B and changes none', async () => {
    const start = Date.now();
    const exporting = await createOperation(ticked.id, 'export');
    const deleting = await createOperation(ticked.id, 'delete');
    // B's own operation is there for the same ticks, due tomorrow.
    await createOperation(B.id, 'export', { notBefore: new Date(start + DAY) });
    await plantRetained(B, '2020-01-tick');
    const theirs = { files: filesOf(B), rows: await rowsOf(B), platform: await platformRowsOf(B) };
    const outcomes: string[] = [];
    const seen = await watched(async () => {
      for (let i = 1; i <= 6 && outcomes.length < 2; i++) {
        const summary = await tick(new Date(start + i * 61_000), {
          tenantIds: [ticked.id, B.id],
          runners: {
            export: createExportRunner(),
            delete: createDeleteRunner({ onlyTables: ['file_objects'] }),
          },
          perTick: [],
          hourly: {},
        });
        expect(summary.errors).toEqual({});
        const { kind, outcome: ended } = summary.operation ?? {};
        if (ended !== 'more' && ended !== 'waiting') outcomes.push(`${kind} ${ended}`);
      }
    });
    expect(outcomes).toEqual(['export done', 'delete done']);
    for (const { id } of [exporting, deleting]) {
      expect((await operationRow(id))?.state).toBe('done');
    }
    expect([...seen.tenants.keys()]).toEqual([ticked.id]);
    const answered = `${seen.platform}\n${seen.tenants.get(ticked.id)?.join('\n')}`;
    expect(answered).toContain(ticked.marker);
    expect(ofB.filter((value) => answered.includes(value))).toEqual([]);
    expect(filesOf(B)).toEqual(theirs.files);
    expect(await rowsOf(B)).toEqual(theirs.rows);
    expect(await platformRowsOf(B)).toEqual(theirs.platform);
  });

  it("lifecycle: an archive run's copy reads each tenant through its own database handle, writes A's rows to A's file only, and changes nothing of B but B's own archive file of the part", async () => {
    // The real part of this month, shown as one of 16 months ago under this file's database id.
    const real = (await datedPartsStatus('main')).find(
      (p) => p.parent === AUDIT_TABLES[0] && p.lowerAt?.getTime() === month(0).getTime(),
    );
    if (!real) throw new Error('the test database has no part of the current month');
    const shown: DatedPartStatus = { ...real, lowerAt: month(-16), upperAt: month(-15) };
    const seams = {
      databaseIds: async () => [RUN_DATABASE],
      configuredIds: () => [RUN_DATABASE],
      status: async () => [shown],
      tenantDatabaseId: () => 'main',
    };
    const keyOf = (t: Subject) =>
      retainedKey(t.id, 'audit', `${month(-16).toISOString().slice(0, 7)}-archive`);
    const theirs = { files: filesOf(B), rows: await rowsOf(B), platform: await platformRowsOf(B) };
    const now = new Date();
    const scope = { tenantIds: [A.id, B.id], databaseIds: [RUN_DATABASE], runners: {} };
    const seen = await watched(async () => {
      const made = await tick(now, {
        ...scope,
        perTick: [],
        hourly: { archiveRuns: createArchiveRuns(seams) },
      });
      expect(made.hourly.archiveRuns).toEqual({ ran: true, units: 1 });
      const copied = await tick(now, {
        ...scope,
        perTick: [{ name: 'archiveSlice', run: createArchiveSlice({ ...seams, pageSize: 2 }) }],
        hourly: {},
      });
      expect(copied.errors).toEqual({});
      expect(copied.perTick.archiveSlice).toMatchObject({ units: 2, detail: { copied: 1 } });
    });

    expect([...seen.tenants.keys()].sort()).toEqual([A.id, B.id].sort());
    for (const [own, other] of [
      [A, B],
      [B, A],
    ] as const) {
      const answered = seen.tenants.get(own.id)?.join('\n') ?? '';
      expect(answered).toContain(own.marker);
      expect(answered).not.toContain(other.id);
      expect(answered).not.toContain(other.marker);
      const lines = await retainedLines(keyOf(own));
      expect(lines.length).toBeGreaterThan(0);
      expect(new Set(lines.map((l) => l.tenant_id))).toEqual(new Set([own.id]));
      const text = JSON.stringify(lines);
      expect(text).toContain(own.marker);
      expect(text).not.toContain(other.marker);
    }
    // No audit value passes through the platform rows of the run.
    for (const t of [A, B]) expect(seen.platform).not.toContain(t.marker);

    const { [keyOf(B)]: added, ...rest } = filesOf(B);
    expect(added).toEqual(expect.any(String));
    expect(rest).toEqual(theirs.files);
    expect(await rowsOf(B)).toEqual(theirs.rows);
    const after = await platformRowsOf(B);
    const fresh = after.filter((line) => !theirs.platform.includes(line));
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatch(/^platform\.retained_archives /);
    expect(fresh[0]).toContain(keyOf(B));
    expect(after.filter((line) => theirs.platform.includes(line))).toEqual(theirs.platform);
  });
});

describe('K1, the lifecycle procedures (T11F)', () => {
  let stopped: Awaited<ReturnType<typeof createOperation>>;
  useOwnWork(() => [asked.id, removed.id]);
  beforeAll(async () => {
    // An export that stopped inside a table whose key is an address of the tenant.
    // Due from a time in whole milliseconds, as the runner's clock reads it: by the database's own
    // microseconds it would not be due yet when it is claimed within the same millisecond.
    stopped = await createOperation(halted.id, 'export', { notBefore: new Date() });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    await runOperationInline(stopped.id, 60_000, {
      seams: {
        runners: {
          export: createExportRunner({
            pageRows: 1,
            entryRows: 1,
            afterAppend: async (_phase, _unit, id) => {
              const { after } = ((await operationRow(id))?.cursor ?? {}) as { after?: unknown };
              if (JSON.stringify(after ?? null).includes(halted.marker)) throw new Error('stopped');
            },
          }),
        },
      },
    });
    quiet.mockRestore();
  });

  /** What each case below asks; each case proves that it asked its own list, no more and no less. */
  const ASKED = {
    halted: ['lifecycle.cancel', 'lifecycle.operations'],
    exported: [
      'lifecycle.archiveRuns',
      'lifecycle.exportLink',
      'lifecycle.operations',
      'lifecycle.retention',
      'lifecycle.setRetention',
    ],
    removed: [
      'lifecycle.archiveLink',
      'lifecycle.archives',
      'lifecycle.cancel',
      'lifecycle.certificate',
      'lifecycle.operations',
      'lifecycle.setRetention',
    ],
  };

  /** Calls procedures about `t`: every answer is 200 and holds no value of `t`. */
  const askingAbout = (t: Subject) => {
    const answered = new Set<string>();
    const before = written.length;
    return {
      call: async (name: string, input: unknown): Promise<unknown> => {
        const res = await staff.call(name, input);
        const text = JSON.stringify(res.data);
        expect(res.status, `${name}: ${text}`).toBe(200);
        expect(text, name).not.toContain(t.marker);
        answered.add(name);
        return res.data;
      },
      /** The procedures of the list all answered, and their staff audit rows hold no value either. */
      done: (names: string[]) => {
        expect([...answered].sort()).toEqual([...names].sort());
        const rows = written.slice(before);
        expect(rows.length).toBeGreaterThan(0);
        expect(JSON.stringify(rows)).not.toContain(t.marker);
      },
    };
  };
  const fileBehind = async (link: unknown): Promise<string> => {
    const res = await staff.get((link as { url: string }).url);
    expect(res.status).toBe(200);
    return gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8');
  };

  it('lifecycle: the three cases below ask every lifecycle procedure of the contract', () => {
    const names = procedurePaths(adminContract).filter((p) => p.startsWith('lifecycle.'));
    expect(names.length).toBeGreaterThan(5);
    expect([...new Set(Object.values(ASKED).flat())].sort()).toEqual([...names].sort());
  });

  it('lifecycle: no lifecycle procedure answers a record value while an export stands on one, nor after its cancel', async () => {
    const t = halted;
    const { call, done } = askingAbout(t);
    const standing = await operationRow(stopped.id);
    expect(standing?.state).toBe('running');
    expect(JSON.stringify(standing?.cursor.after)).toContain(t.marker);
    await call('lifecycle.operations', { tenantId: t.id });
    await call('lifecycle.cancel', { operationId: stopped.id, reason: 'k1' });
    await tick(new Date(Date.now() + HOUR), { tenantIds: [t.id], perTick: [], hourly: {} });
    await call('lifecycle.operations', { tenantId: t.id });
    done(ASKED.halted);
  });

  it('lifecycle: no lifecycle procedure answers a record value of an exported tenant; only the file behind the link holds them', async () => {
    const t = asked;
    const { call, done } = askingAbout(t);
    const { operationId } = (await staff.call('tenants.export', { tenantId: t.id })).data as {
      operationId: string;
    };
    expect(await fileBehind(await call('lifecycle.exportLink', { operationId }))).toContain(
      t.marker,
    );
    await call('lifecycle.setRetention', { tenantId: t.id, auditKeepYears: 8, reason: 'k1' });
    await call('lifecycle.retention', { tenantId: t.id });
    await call('lifecycle.archiveRuns', {});
    await call('lifecycle.operations', { tenantId: t.id });
    done(ASKED.exported);
  });

  it('lifecycle: no lifecycle procedure answers a record value of a deleted tenant; only the files behind the links hold them', async () => {
    const t = removed;
    const { call, done } = askingAbout(t);
    // Its operations outlive it: an export cancelled where the one of the first case stood (its
    // position is written here, not reached), a whole export, and a longer retention.
    const cancelled = await createOperation(t.id, 'export');
    await platform(
      'update platform.tenant_operations set cursor = $2::text::jsonb where id = $1::uuid',
      [cancelled.id, JSON.stringify({ after: [`1.${t.marker}@example.test`] })],
    );
    await call('lifecycle.cancel', { operationId: cancelled.id, reason: 'k1' });
    const exported = await staff.call('tenants.export', { tenantId: t.id });
    expect(exported.status).toBe(200);
    await call('lifecycle.setRetention', { tenantId: t.id, auditKeepYears: 8, reason: 'k1' });
    await setStatus(t.id, 'closed');
    const deleted = await staff.call('tenants.delete', {
      tenantId: t.id,
      confirmSubdomain: t.subdomain,
    });
    expect(deleted.data).toMatchObject({ deleted: true });
    await call('lifecycle.certificate', { tenantId: t.id });
    await call('lifecycle.operations', { tenantId: t.id });
    const { items } = (await call('lifecycle.archives', { tenantId: t.id })) as {
      items: { id: string }[];
    };
    expect(items.length).toBeGreaterThan(0);
    const files: string[] = [];
    for (const { id } of items) {
      files.push(await fileBehind(await call('lifecycle.archiveLink', { archiveId: id })));
    }
    expect(files.join('\n')).toContain(t.marker);
    done(ASKED.removed);
  });
});
