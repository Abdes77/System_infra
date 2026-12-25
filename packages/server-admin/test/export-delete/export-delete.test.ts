// Tenant export and deletion (S075, T03S20): the archive of one tenant holds every row of it, the
// bytes of its stored files, and nothing of another (since T11FS07 an export is an operation whose
// file of format 2 is downloaded through `lifecycle.exportLink` and the ops store's local route);
// deleting a closed tenant leaves no row and no object of it, and nothing of another changed, its
// email rows of the platform (T09CS01) included.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { type DbTarget, getTenantDb, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { withConn } from '@erp/db/testing';
import { createLocalObjectStore, type LocalObjectStore } from '@erp/server/adapters';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { withManagerRows } from '../../../db/test/ads-managers-lock.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { createExportRunner } from '../../src/lifecycle/export.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';
import { deleteTenant } from '../../src/procedures/delete.ts';
import {
  ADMIN_TEST_HOST,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
const app = staffApp();
const TARGET: DbTarget = 'tenant';

interface Tenant {
  tenantId: string;
  subdomain: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  subscriptionId: string;
  users: Record<string, string>;
  fileId: string;
  ids: string[];
}

/** The derived index tables and the copy bookkeeping of the split: the archive leaves them out. */
const DERIVED = ['record_index', 'record_index_v2', 'record_index_fields', 'records_copy_dirty'];
/**
 * The record table a tenant's layout does not use (design part-02 2.15): the archive leaves it
 * out too, so a split tenant's archive never holds the stale rows of the old table.
 */
const UNUSED = { legacy: 'records_v2', split: 'records' } as const;
/** The stage of a tenant restore (part 38): the archive leaves it out too. */
const STAGE = ['restore_stage'];
/** The ids noted while a type moves to its own table (part 33, `transient`): left out too. */
const MOVE_NOTES = ['record_type_move_dirty'];
/** Stored totals and the record versions they counted (TS9B), derived from the records: left out. */
const TOTALS = ['totals_rollup_rows', 'totals_rollup_members'];

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

async function tenantTables(): Promise<string[]> {
  const rows = await withConn('migrator', TARGET, (c) =>
    c.query<{ name: string }>(
      `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
    ),
  );
  return rows.map((r) => r.name);
}

/** Row count of every table of schema tenant for one tenant. */
async function tenantCounts(tenantId: string): Promise<Record<string, number>> {
  const tables = await tenantTables();
  return withConn('migrator', TARGET, async (c) => {
    const out: Record<string, number> = {};
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    for (const t of tables) {
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from tenant.${quote(t)} where tenant_id = $1::uuid`,
        [tenantId],
      );
      out[t] = row?.n ?? 0;
    }
    await c.query('commit');
    return out;
  });
}

/** `count(*)` of `from <sql>` on the platform database, `$1` being the tenant id. */
const platformCount = async (sql: string, tenantId: string): Promise<number> =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query<{ n: number }>(`select count(*)::int as n from ${sql}`, [tenantId]),
    )
  )[0]?.n ?? -1;

/** The process id of a connection's backend. */
const backendOf = async (c: SqlRunner): Promise<number> =>
  Number((await c.query('select pg_backend_pid() as pid'))[0]?.pid);
/** How many backends wait for a lock that `pid` holds, directly or behind one that waits for it. */
const waitingBehind = (pid: number): Promise<number> =>
  platformCount(
    `(with recursive w (pid) as (
        select $1::int
        union
        select l.pid from w, (select distinct pid from pg_locks where not granted) l
         where w.pid = any(pg_blocking_pids(l.pid))
      ) select pid from w) x where x.pid <> $1::int`,
    String(pid),
  );
/** Waits until one other backend waits for a lock that `pid` holds. */
const untilOneWaitsFor = (pid: number) =>
  expect
    .poll(
      () =>
        platformCount(
          '(select distinct pid from pg_locks where not granted) l where $1::int = any(pg_blocking_pids(l.pid))',
          String(pid),
        ),
      { interval: 20, timeout: 4000 },
    )
    .toBe(1);

/** The tenant's rows of the three email tables of the platform, as `table:row` text. */
const mailRows = async (tenantId: string): Promise<string[]> =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query<{ r: string }>(
        `select 'email_domains:' || x::text as r from platform.email_domains x
          where x.tenant_id = $1::uuid
         union all
         select 'email_sends:' || x::text from platform.email_sends x where x.tenant_id = $1::uuid
         union all
         select 'email_tenant_state:' || x::text from platform.email_tenant_state x
          where x.tenant_id = $1::uuid
         order by 1`,
        [tenantId],
      ),
    )
  ).map((row) => row.r);

/** One row of every tenant table (the row factories of the isolation test), and one more file. */
async function fillTenant(tenantId: string): Promise<{ fileId: string; ids: string[] }> {
  const tables = await tenantTables();
  const ids: string[] = [tenantId];
  const fileId = newId();
  await withConn('migrator', TARGET, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const put = async (table: string, row: Record<string, unknown>) => {
      // Only the columns the row names: the others take their defaults.
      const columns = Object.keys(row).map(quote).join(', ');
      await c.query(
        `insert into tenant.${quote(table)} (${columns})
         select ${columns} from jsonb_populate_record(null::tenant.${quote(table)}, $1::jsonb)`,
        [JSON.stringify(row)],
      );
      for (const value of Object.values(row)) {
        if (typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value)) ids.push(value);
      }
    };
    for (const table of tables) {
      const factory = tenantRows[table];
      if (!factory) throw new Error(`no row factory for tenant.${table}`);
      const made = factory(tenantId);
      for (const p of [...(made.parents ?? []), { table, row: made.row }]) {
        await put(p.table, p.row);
      }
    }
    await put('files', {
      tenant_id: tenantId,
      id: fileId,
      kind: 'test',
      content_type: 'text/plain',
      size: 5,
      bytes: '\\x68656c6c6f',
    });
    await c.query('commit');
  });
  return { fileId, ids };
}

/**
 * A tenant with one row in every tenant table, pinned to `layout` whatever the layout of the run:
 * the cases below name the table of each layout and the stale rows of the other.
 */
async function makeTenant(
  label: string,
  emails: string[],
  layout: 'legacy' | 'split' = 'legacy',
): Promise<Tenant> {
  const subdomain = unique(label);
  const seeded = await seedTenant({ subdomain, plan: 'standard', users: emails });
  const { tenantId } = seeded;
  await setRecordStorage(tenantId, layout);
  const stripeCustomerId = `cus_${unique(label)}`;
  const stripeSubscriptionId = `sub_${unique(label)}`;
  const subscriptionId = newId();
  await withConn('migrator', 'platform', async (c) => {
    await c.query('update auth.organization set stripe_customer_id = $2 where id = $1::uuid', [
      tenantId,
      stripeCustomerId,
    ]);
    await c.query(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_customer_id, stripe_subscription_id, status, seats)
       values ($1, 'standard', $2, $3, $4, 'active', 2)`,
      [subscriptionId, tenantId, stripeCustomerId, stripeSubscriptionId],
    );
    await c.query(
      `insert into platform.usage_daily (tenant_id, day, metric, value)
       values ($1, '2026-01-02', 'api_calls', 4200000000)`,
      [tenantId],
    );
    await c.query('insert into platform.tenant_overrides (tenant_id) values ($1)', [tenantId]);
    // Tenant mail's platform rows (T09CS01): a sending domain, a noted send and a pause.
    await c.query(
      `insert into platform.email_domains (domain, tenant_id, status, provider)
       values ($1, $2::uuid, 'verified', 'resend')`,
      [`mail-${subdomain}.example.test`, tenantId],
    );
    await c.query(
      `insert into platform.email_sends (provider_id, tenant_id, message_id)
       values ($1, $2::uuid, $3::uuid)`,
      [`send-${tenantId}`, tenantId, newId()],
    );
    await c.query(
      `insert into platform.email_tenant_state (tenant_id, paused_at, paused_reason)
       values ($1::uuid, now(), 'bounce_rate')`,
      [tenantId],
    );
  });
  const filled = await fillTenant(tenantId);
  return {
    tenantId,
    subdomain,
    stripeCustomerId,
    stripeSubscriptionId,
    subscriptionId,
    users: seeded.users,
    fileId: filled.fileId,
    ids: [...filled.ids, subscriptionId, ...Object.values(seeded.users)],
  };
}

/** Files of the object store of one tenant: rows of `tenant.file_objects` and their bytes. */
interface StoredFiles {
  /** Rows whose bytes still exist, with the bytes the store holds. */
  live: Map<string, Buffer>;
  /** A row marked deleted whose bytes are still in the store: the export leaves them out. */
  deleted: string;
}

/** Two live stored files (text and binary) and one deleted one, rows and objects. */
async function storeFiles(
  store: LocalObjectStore,
  tenantId: string,
  text: string,
): Promise<StoredFiles> {
  const binary = Buffer.alloc(1500);
  for (let i = 0; i < binary.length; i++) binary[i] = (i * 7 + text.length) % 256;
  const live = new Map<string, Buffer>([
    [newId(), Buffer.from(text, 'utf8')],
    [newId(), binary],
  ]);
  const deleted = newId();
  await withConn('migrator', TARGET, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    for (const [id, bytes] of [...live, [deleted, Buffer.from('gone')] as const]) {
      await c.query(
        `insert into tenant.file_objects
           (tenant_id, id, kind, name, content_type, size, status, deleted_at)
         values ($1, $2, 'attachment', 'f.bin', 'application/octet-stream', $3, 'clean', $4)`,
        [tenantId, id, bytes.length, id === deleted ? new Date().toISOString() : null],
      );
    }
    await c.query('commit');
  });
  for (const [id, bytes] of [...live, [deleted, Buffer.from('gone')] as const]) {
    await store.write({
      tenantId,
      fileId: id,
      contentType: 'application/octet-stream',
      bytes: new Uint8Array(bytes),
    });
  }
  return { live, deleted };
}

/**
 * The file of an export operation run to its end through the tick's inline run with `runner`
 * (default: the tick's own), read from the ops store.
 */
async function exportFile(
  operationId: string,
  runner?: ReturnType<typeof createExportRunner>,
): Promise<Buffer> {
  let state: string | null = null;
  for (let i = 0; i < 20 && state !== 'done'; i++) {
    state = await runOperationInline(
      operationId,
      20_000,
      runner ? { seams: { runners: { export: runner } } } : {},
    );
    expect(state, 'the export ends done').not.toMatch(/failed|cancelled/);
  }
  expect(state).toBe('done');
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ key: string }>(
      `select result->>'key' as key from platform.tenant_operations where id = $1::uuid`,
      [operationId],
    ),
  );
  const bytes = await opsStore()?.read(row?.key as string);
  expect(bytes, 'the file of the export').toBeTruthy();
  return Buffer.from(bytes as Uint8Array);
}

/** The entries of a gzip-compressed tar archive: name to bytes. */
function untar(archive: Buffer): Map<string, Buffer> {
  const tar = gunzipSync(archive);
  const entries = new Map<string, Buffer>();
  let at = 0;
  while (at + 512 <= tar.length) {
    const header = tar.subarray(at, at + 512);
    if (header.every((b) => b === 0)) break;
    const text = (from: number, to: number) =>
      header.subarray(from, to).toString('utf8').replace(/\0.*$/s, '');
    const name = text(0, 100);
    const size = Number.parseInt(text(124, 136), 8);
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (header[i] as number);
    expect(sum, `checksum of ${name}`).toBe(Number.parseInt(text(148, 154), 8));
    entries.set(name, Buffer.from(tar.subarray(at + 512, at + 512 + size)));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return entries;
}

const lines = (entry: Buffer | undefined): Record<string, unknown>[] =>
  (entry?.toString('utf8') ?? '')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);

/** The entries of a tenant table (`tenant/<table>/<00001>.jsonl`, …), in order. */
const tableEntries = (entries: Map<string, Buffer>, table: string): string[] =>
  [...entries.keys()].filter((k) => k.startsWith(`tenant/${table}/`)).sort();

/** The lines of every entry of a tenant table, in order. */
const tableLines = (entries: Map<string, Buffer>, table: string): Record<string, unknown>[] =>
  tableEntries(entries, table).flatMap((name) => lines(entries.get(name)));

describe('tenant export and deletion', () => {
  let owner: StaffTestSession;
  let support: StaffTestSession;
  let a: Tenant;
  let b: Tenant;
  const shared = `${unique('shared')}@example.test`;
  const onlyA = `${unique('a')}@example.test`;
  const onlyB = `${unique('b')}@example.test`;
  // One folder for the local object store, shared by both tenants.
  const objectsDir = mkdtempSync(join(tmpdir(), 'erp-admin-objects-'));
  const store = createLocalObjectStore(objectsDir);
  let filesA: StoredFiles;
  let filesB: StoredFiles;

  const exportOf = (session: StaffTestSession, tenantId: string) =>
    app.fetch(
      new Request(`https://${ADMIN_TEST_HOST}/api/rpc/tenants/export`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: `https://${ADMIN_TEST_HOST}`,
          cookie: session.cookie,
        },
        body: JSON.stringify({ json: { tenantId } }),
      }),
    );
  const del = (session: StaffTestSession, tenantId: string, confirmSubdomain: string) =>
    app.call('tenants.delete', { tenantId, confirmSubdomain }, session.cookie);
  /**
   * The deletion runs in the background (T11FS05): the answer names its operation, and `deleted`
   * is true when it finished in the request; otherwise it is run here to its end, as the tick
   * would.
   */
  const deletion = async (data: unknown): Promise<string> => {
    expect(data).toEqual({ deleted: expect.any(Boolean), operationId: expect.any(String) });
    const { deleted, operationId } = data as { deleted: boolean; operationId: string };
    let state = deleted ? 'done' : null;
    for (let i = 0; i < 20 && state !== 'done'; i++) {
      state = await runOperationInline(operationId, 20_000);
      expect(state, 'the deletion ends done').not.toMatch(/failed|cancelled/);
    }
    expect(state).toBe('done');
    return operationId;
  };
  let deletionOfA = '';
  const auditRows = (action: string, tenantId: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query<{ detail: Record<string, unknown>; staff_id: string }>(
        'select detail, staff_id from platform.staff_audit where action = $1 and target = $2',
        [action, `tenant:${tenantId}`],
      ),
    );

  // The deletion cancels the tenant's subscriptions first (T06BS10): a Stripe stand-in answers;
  // the planted subscription ids are unknown to it, so each is `not_found` and the deletion goes on.
  let mock: StripeMock;

  beforeAll(async () => {
    mock = await startStripeMock({ port: 0 });
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    vi.stubEnv('STRIPE_MOCK_URL', mock.url);
    vi.stubEnv('FILES_S3_BUCKET', '');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('APP_ENV', 'test');
    vi.stubEnv('FILES_DIR', objectsDir);
    // The retained audit log of a deleted tenant (T11FS05) goes to a folder of this file.
    vi.stubEnv('OPS_S3_BUCKET', '');
    vi.stubEnv('OPS_DIR', mkdtempSync(join(tmpdir(), 'erp-admin-ops-')));
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
      ),
    );
    owner = await signInStaff('owner');
    support = await signInStaff('support');
    a = await makeTenant('xa', [shared, onlyA]);
    b = await makeTenant('xb', [shared, onlyB]);
    filesA = await storeFiles(store, a.tenantId, 'bytes of A');
    filesB = await storeFiles(store, b.tenantId, 'bytes of B');
    a.ids.push(...filesA.live.keys(), filesA.deleted);
    b.ids.push(...filesB.live.keys(), filesB.deleted);
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await mock?.close();
  });

  /**
   * The archive of a tenant the staff way: `tenants.export` answers its operation (run here to its
   * end, as the tick would, when the request left some), `lifecycle.exportLink` its link, and the
   * link the file through the ops store's local route. `all` is what the tenant's tables held once
   * the export was done: the link then adds its own row to the tenant's audit log.
   */
  const downloaded = async (
    tenantId: string,
    subdomain: string,
  ): Promise<{ entries: Map<string, Buffer>; all: Record<string, number> }> => {
    const res = await exportOf(owner, tenantId);
    expect(res.status).toBe(200);
    const { json } = (await res.json()) as { json: { operationId: string } };
    expect(json).toEqual({ operationId: expect.any(String) });
    const file = await exportFile(json.operationId);
    const all = await tenantCounts(tenantId);
    const link = await app.call(
      'lifecycle.exportLink',
      { operationId: json.operationId },
      owner.cookie,
    );
    expect(link.status, JSON.stringify(link.data)).toBe(200);
    const { url, fileName, bytes } = link.data as { url: string; fileName: string; bytes: number };
    expect(fileName).toBe(`tenant-${subdomain}.tar.gz`);
    expect(bytes).toBe(file.length);
    const got = await app.fetch(new Request(`https://${ADMIN_TEST_HOST}${url}`));
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('application/gzip');
    expect(got.headers.get('content-disposition')).toContain(`tenant-${subdomain}.tar.gz`);
    const body = Buffer.from(await got.arrayBuffer());
    expect(body.equals(file)).toBe(true);
    return { entries: untar(body), all };
  };

  /** The archive of a tenant, checked table by table against the rows of its layout. */
  const archiveOf = async (tenantId: string, subdomain: string, layout: 'legacy' | 'split') => {
    const { entries, all } = await downloaded(tenantId, subdomain);

    const manifest = JSON.parse(entries.get('manifest.json')?.toString('utf8') ?? '{}') as {
      format: number;
      tenantId: string;
      snapshot: string;
      counts: Record<string, number>;
      entries: Record<string, number>;
    };
    expect(manifest.format).toBe(2);
    expect(manifest.snapshot).toBe('live');
    expect(manifest.tenantId).toBe(tenantId);
    const left = [...DERIVED, ...STAGE, ...MOVE_NOTES, ...TOTALS, UNUSED[layout]];
    for (const t of left) expect(all[t], t).toBeGreaterThan(0);
    const counts = Object.fromEntries(Object.entries(all).filter(([t]) => !left.includes(t)));
    for (const t of left) {
      expect(tableEntries(entries, t), t).toEqual([]);
      expect(manifest.counts[`tenant.${t}`], t).toBeUndefined();
    }
    for (const [table, n] of Object.entries(counts)) {
      expect(n, table).toBeGreaterThan(0);
      expect(manifest.counts[`tenant.${table}`], table).toBe(n);
      expect(tableLines(entries, table), table).toHaveLength(n);
      expect(tableEntries(entries, table), table).toEqual([`tenant/${table}/00001.jsonl`]);
    }
    expect(Object.keys(manifest.counts).filter((k) => k.startsWith('tenant.'))).toHaveLength(
      Object.keys(counts).length,
    );
    return { entries, manifest };
  };

  it('archives every table of A with counts that match, files as entries, and nothing of B', async () => {
    const { entries, manifest } = await archiveOf(a.tenantId, a.subdomain, 'legacy');
    const platform = (table: string, column = 'tenant_id') =>
      platformCount(`platform.${table} where ${column} = $1::uuid`, a.tenantId);
    expect(manifest.counts).toMatchObject({
      'platform.tenants': 1,
      'platform.tenant_domains': await platform('tenant_domains'),
      'platform.tenant_overrides': 1,
      'platform.tenant_billing': await platform('tenant_billing'),
      'platform.usage_daily': 1,
      'auth.organization': 1,
      'auth.members': 2,
      'auth.invitations': 0,
      'auth.subscriptions': 1,
    });
    expect(manifest.counts['platform.tenant_domains']).toBeGreaterThan(0);

    // Files are entries of their own, and the lines of the table hold no bytes.
    expect(entries.get(`files/${a.fileId}`)?.toString('utf8')).toBe('hello');
    // Stored files: one entry per row whose bytes still exist, with exactly those bytes; none for
    // the deleted row (its bytes are still in the store) nor for a row whose object is missing.
    const stored = [...entries.keys()].filter((k) => k.startsWith('file_objects/')).sort();
    expect(stored).toEqual([...filesA.live.keys()].map((id) => `file_objects/${id}`).sort());
    for (const [id, bytes] of filesA.live) {
      expect(entries.get(`file_objects/${id}`)?.equals(bytes), id).toBe(true);
    }
    expect(entries.has(`file_objects/${filesA.deleted}`)).toBe(false);
    expect(manifest.entries.file_objects).toBe(filesA.live.size);
    expect(manifest.entries.files).toBe(manifest.counts['tenant.files']);
    expect(tableLines(entries, 'file_objects').map((r) => r.id)).toEqual(
      expect.arrayContaining([...filesA.live.keys(), filesA.deleted]),
    );
    // One entry per table with rows, per file, per platform and sign-in table, and the manifest.
    const sum = (values: number[]) => values.reduce((x, y) => x + y, 0);
    expect(entries.size).toBe(1 + sum(Object.values(manifest.entries)));
    expect(entries.size).toBe(
      1 +
        Object.keys(manifest.counts).length +
        (manifest.counts['tenant.files'] as number) +
        filesA.live.size,
    );
    expect(tableLines(entries, 'files').every((f) => !('bytes' in f))).toBe(true);
    expect(lines(entries.get('platform/usage_daily.jsonl'))[0]).toMatchObject({
      value: '4200000000',
    });

    // A's subscription and customer are in, B's are not, and no id of B appears anywhere.
    expect(lines(entries.get('auth/subscriptions.jsonl'))).toHaveLength(1);
    expect(lines(entries.get('auth/subscriptions.jsonl'))[0]).toMatchObject({
      stripe_subscription_id: a.stripeSubscriptionId,
      reference_id: a.tenantId,
    });
    expect(lines(entries.get('auth/organization.jsonl'))[0]).toMatchObject({
      id: a.tenantId,
      stripe_customer_id: a.stripeCustomerId,
    });
    const text = [...entries.values()].map((e) => e.toString('latin1')).join('\n');
    expect(text).toContain(a.stripeSubscriptionId);
    expect(text).toContain(shared);
    const theirs = [b.stripeSubscriptionId, b.stripeCustomerId, b.subdomain, onlyB, ...b.ids];
    for (const id of theirs.filter((x) => !a.ids.includes(x))) expect(text, id).not.toContain(id);
  });

  it('archives the record table of the tenant’s layout only: records_v2 for a split tenant', async () => {
    const c = await makeTenant('xc', [`${unique('c')}@example.test`], 'split');
    const idsOf = (table: 'records' | 'records_v2', tenantId: string) =>
      withConn('migrator', TARGET, async (conn) => {
        await conn.query('begin');
        try {
          await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
          const rows = await conn.query<{ id: string }>(
            `select id::text from tenant.${table} where tenant_id = $1::uuid order by id`,
            [tenantId],
          );
          return rows.map((r) => r.id);
        } finally {
          await conn.query('rollback');
        }
      });
    const { entries, manifest } = await archiveOf(c.tenantId, c.subdomain, 'split');
    const live = await idsOf('records_v2', c.tenantId);
    const stale = await idsOf('records', c.tenantId);
    expect(live.length).toBeGreaterThan(0);
    expect(stale.length).toBeGreaterThan(0);
    expect(manifest.counts['tenant.records_v2']).toBe(live.length);
    expect(tableLines(entries, 'records_v2').map((r) => r.id)).toEqual(live);
    const text = [...entries.values()].map((e) => e.toString('latin1')).join('\n');
    for (const id of stale) expect(text, id).not.toContain(id);

    // And the other way round: a legacy tenant's archive holds no row of records_v2.
    const { entries: of } = await downloaded(b.tenantId, b.subdomain);
    expect(tableEntries(of, 'records_v2')).toEqual([]);
    expect(tableLines(of, 'records').map((r) => r.id)).toEqual(await idsOf('records', b.tenantId));
    const notLive = await idsOf('records_v2', b.tenantId);
    expect(notLive.length).toBeGreaterThan(0);
    const bText = [...of.values()].map((e) => e.toString('latin1')).join('\n');
    for (const id of notLive) expect(bText, id).not.toContain(id);
  });

  it('exports the rows of stored files without their bytes when there is no object store', async () => {
    // The ops store stays (production would have neither here); only the object store is gone.
    const operation = await createOperation(a.tenantId, 'export', { notBefore: new Date() });
    const entries = untar(
      await exportFile(operation.id, createExportRunner({ objects: () => null })),
    );
    const manifest = JSON.parse(entries.get('manifest.json')?.toString('utf8') ?? '{}') as {
      counts: Record<string, number>;
      entries: Record<string, number>;
    };
    expect([...entries.keys()].filter((k) => k.startsWith('file_objects/'))).toEqual([]);
    expect(manifest.entries.file_objects).toBe(0);
    const rows = tableLines(entries, 'file_objects');
    expect(rows).toHaveLength(manifest.counts['tenant.file_objects'] as number);
    expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining([...filesA.live.keys()]));
  });

  it('refuses support on both procedures, and a bad or unknown id', async () => {
    expect((await exportOf(support, a.tenantId)).status).toBe(403);
    expect((await del(support, a.tenantId, a.subdomain)).status).toBe(403);
    expect((await exportOf(owner, 'x')).status).toBe(422);
    expect((await exportOf(owner, newId())).status).toBe(404);
    expect((await auditRows('tenants.export', a.tenantId)).length).toBeGreaterThanOrEqual(1);
    // The link opens record data: each one handed out left its row, naming the operation.
    const links = await auditRows('lifecycle.exportLink', a.tenantId);
    expect(links.length).toBeGreaterThanOrEqual(1);
    expect(links[0]?.detail).toMatchObject({ operationId: expect.any(String) });
  });

  it('refuses to delete an active tenant, or with a wrong subdomain, and deletes nothing', async () => {
    const active = await del(owner, a.tenantId, a.subdomain);
    expect(active.status).toBe(422);
    expect(active.data).toMatchObject({ data: { issues: [{ code: 'not_closed' }] } });
    expect((await app.call('tenants.close', { tenantId: a.tenantId }, owner.cookie)).status).toBe(
      200,
    );
    const wrong = await del(owner, a.tenantId, b.subdomain);
    expect(wrong.status).toBe(422);
    expect(wrong.data).toMatchObject({ data: { issues: [{ code: 'subdomain_mismatch' }] } });
    expect((await del(owner, a.tenantId, '')).status).toBe(422);
    expect((await del(owner, newId(), a.subdomain)).status).toBe(404);
    expect((await tenantCounts(a.tenantId)).files).toBe(2);
    expect(await platformCount('auth.subscription where reference_id = $1::uuid', a.tenantId)).toBe(
      1,
    );
    expect(await auditRows('tenants.delete', a.tenantId)).toHaveLength(0);
  });

  it('deletes A completely and changes nothing of B', async () => {
    const before = await tenantCounts(b.tenantId);
    const mailOfB = await mailRows(b.tenantId);
    expect(mailOfB.map((r) => r.split(':')[0])).toEqual([
      'email_domains',
      'email_sends',
      'email_tenant_state',
    ]);
    const members = (id: string) =>
      platformCount('auth.member where organization_id = $1::uuid', id);
    const membersOfB = await members(b.tenantId);
    // Sign-in codes: those of the user of A alone go; those of a user whose address merely ends
    // with that address, of a user who asked to move to it, and of the shared user stay.
    const codes = {
      gone: [
        `sign-in-otp-${onlyA}`,
        `forget-password-otp-${onlyA}`,
        `change-email-otp-${a.users[onlyA]}:new-${onlyA}`,
      ],
      kept: [
        `sign-in-otp-x${onlyA}`,
        `change-email-otp-${b.users[onlyB]}:${onlyA}`,
        `sign-in-otp-${shared}`,
      ],
    };
    await withConn('migrator', 'platform', async (c) => {
      for (const identifier of [...codes.gone, ...codes.kept]) {
        await c.query(
          `insert into auth.verification (id, identifier, value, expires_at)
           values ($1, $2, 'hash', now() + interval '5 minutes')`,
          [newId(), identifier],
        );
      }
    });
    expect(existsSync(join(objectsDir, 't', a.tenantId))).toBe(true);
    const res = await del(owner, a.tenantId, a.subdomain);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    deletionOfA = await deletion(res.data);

    // A's objects are gone; B's, in the same folder, are untouched.
    expect(existsSync(join(objectsDir, 't', a.tenantId))).toBe(false);
    for (const id of [...filesA.live.keys(), filesA.deleted]) {
      expect(await store.read({ tenantId: a.tenantId, fileId: id }), id).toBeNull();
    }
    for (const [id, bytes] of filesB.live) {
      expect(
        Buffer.from((await store.read({ tenantId: b.tenantId, fileId: id })) ?? []).equals(bytes),
        id,
      ).toBe(true);
    }
    expect(await store.read({ tenantId: b.tenantId, fileId: filesB.deleted })).not.toBeNull();

    for (const [table, n] of Object.entries(await tenantCounts(a.tenantId))) {
      expect(n, `tenant.${table}`).toBe(0);
    }
    expect(await tenantCounts(b.tenantId)).toEqual(before);
    for (const sql of [
      'platform.tenants where id = $1::uuid',
      'platform.tenant_domains where tenant_id = $1::uuid',
      'platform.tenant_overrides where tenant_id = $1::uuid',
      'platform.tenant_billing where tenant_id = $1::uuid',
      'platform.usage_daily where tenant_id = $1::uuid',
      'auth.subscription where reference_id = $1::uuid',
      'auth.organization where id = $1::uuid',
      'auth.member where organization_id = $1::uuid',
      'platform.email_domains where tenant_id = $1::uuid',
      'platform.email_sends where tenant_id = $1::uuid',
      'platform.email_tenant_state where tenant_id = $1::uuid',
    ]) {
      expect(await platformCount(sql, a.tenantId), sql).toBe(0);
    }
    expect(await mailRows(b.tenantId), "B's email rows").toEqual(mailOfB);
    for (const sql of [
      'platform.tenants where id = $1::uuid',
      'platform.tenant_domains where tenant_id = $1::uuid',
      'platform.tenant_overrides where tenant_id = $1::uuid',
      'platform.usage_daily where tenant_id = $1::uuid',
      'auth.subscription where reference_id = $1::uuid',
      'auth.organization where id = $1::uuid',
    ]) {
      expect(await platformCount(sql, b.tenantId), sql).toBe(1);
    }
    expect(await members(b.tenantId)).toBe(membersOfB);
    const [org] = await withConn('migrator', 'platform', (c) =>
      c.query('select stripe_customer_id from auth.organization where id = $1::uuid', [b.tenantId]),
    );
    expect(org?.stripe_customer_id).toBe(b.stripeCustomerId);

    // The user of two tenants keeps the account; the user of A alone is gone.
    const user = (id: string | undefined) =>
      platformCount('auth."user" where id = $1::uuid', id ?? '');
    expect(await user(a.users[shared])).toBe(1);
    expect(await user(a.users[onlyA])).toBe(0);
    expect(await user(b.users[onlyB])).toBe(1);
    const code = (identifier: string) =>
      platformCount('auth.verification where identifier = $1', identifier);
    for (const identifier of codes.gone) expect(await code(identifier), identifier).toBe(0);
    for (const identifier of codes.kept) expect(await code(identifier), identifier).toBe(1);
  });

  it('names the Stripe ids of the deleted tenant in the staff audit, and a second delete is not found', async () => {
    // The request's row names the operation; the deletion's own row and its certificate name
    // the Stripe ids (T11FS05).
    const rows = await auditRows('tenants.delete', a.tenantId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.staff_id).toBe(owner.staffId);
    expect(rows[0]?.detail).toMatchObject({ operationId: deletionOfA });
    const own = await auditRows('lifecycle.delete', a.tenantId);
    expect(own).toHaveLength(1);
    expect(own[0]?.staff_id).toBe(owner.staffId);
    expect(own[0]?.detail).toMatchObject({
      operationId: deletionOfA,
      stripeCustomerId: a.stripeCustomerId,
      stripeSubscriptionIds: [a.stripeSubscriptionId],
    });
    const [certificate] = await withConn('migrator', 'platform', (c) =>
      c.query<{ operation_id: string; stripe: unknown }>(
        'select operation_id, stripe from platform.deletion_certificates where tenant_id = $1',
        [a.tenantId],
      ),
    );
    expect(certificate).toEqual({
      operation_id: deletionOfA,
      stripe: { customerId: a.stripeCustomerId, subscriptionIds: [a.stripeSubscriptionId] },
    });
    expect((await del(owner, a.tenantId, a.subdomain)).status).toBe(404);
  });

  it('deletes again without error when nothing of the tenant is left, and keeps B', async () => {
    await expect(deleteTenant(a.tenantId)).resolves.toEqual({
      stripeCustomerId: null,
      stripeSubscriptionIds: [],
    });
    expect(existsSync(join(objectsDir, 't', a.tenantId))).toBe(false);
    for (const [id, bytes] of filesB.live) {
      expect(
        Buffer.from((await store.read({ tenantId: b.tenantId, fileId: id })) ?? []).equals(bytes),
        id,
      ).toBe(true);
    }
    expect(await platformCount('platform.tenants where id = $1::uuid', b.tenantId)).toBe(1);
  });

  it('deletes the inbox routes of the tenant (TINBS01) and keeps those of B', async () => {
    const subdomain = unique('xr');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('r')}@example.test`],
    });
    const route = (owner: string, account: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.inbox_routes (kind, external_id, tenant_id, channel_id)
           values ('test', $1, $2::uuid, $3::uuid)`,
          [account, owner, newId()],
        ),
      );
    await route(tenantId, `route-${tenantId}-1`);
    await route(tenantId, `route-${tenantId}-2`);
    await route(b.tenantId, `route-${b.tenantId}`);
    const routesOfB = () =>
      withConn('migrator', 'platform', (c) =>
        c.query('select x::text as r from platform.inbox_routes x where x.tenant_id = $1::uuid', [
          b.tenantId,
        ]),
      );
    const before = await routesOfB();
    expect(before).toHaveLength(1);
    await deleteTenant(tenantId);
    expect(await platformCount('platform.inbox_routes where tenant_id = $1::uuid', tenantId)).toBe(
      0,
    );
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await routesOfB()).toEqual(before);
  });

  it('deletes the scripts, versions and policy of the tenant (T19AS09) and keeps those of B', async () => {
    const { tenantId } = await seedTenant({
      subdomain: unique('xs'),
      plan: 'standard',
      users: [`${unique('s')}@example.test`],
    });
    const seed = (owner: string, key: string) =>
      withConn('migrator', 'platform', async (c) => {
        const scriptId = newId();
        await c.query(
          `insert into platform.scripts (id, tenant_id, key, name, purpose, created_by, updated_by)
           values ($1::uuid, $2::uuid, $3, 'Script', 'Does a thing.', $4::uuid, $4::uuid)`,
          [scriptId, owner, key, newId()],
        );
        await c.query(
          `insert into platform.script_versions
             (id, script_id, tenant_id, number, state, source, author_id, author_name)
           values ($1::uuid, $2::uuid, $3::uuid, 1, 'draft', 's', $4::uuid, 'Ada')`,
          [newId(), scriptId, owner, newId()],
        );
        await c.query(
          `insert into platform.script_tenant_policy (tenant_id, blocked, reason, set_by)
           values ($1::uuid, true, 'blocked for a test', $2::uuid)`,
          [owner, newId()],
        );
      });
    const scriptRows = (owner: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query<{ r: string }>(
          `select 'scripts:' || x::text as r from platform.scripts x where x.tenant_id = $1::uuid
           union all
           select 'script_versions:' || x::text from platform.script_versions x
            where x.tenant_id = $1::uuid
           union all
           select 'script_tenant_policy:' || x::text from platform.script_tenant_policy x
            where x.tenant_id = $1::uuid
           order by 1`,
          [owner],
        ),
      );
    await seed(tenantId, 'sync_orders');
    await seed(b.tenantId, 'sync_orders');
    expect(await scriptRows(tenantId)).toHaveLength(3);
    const ofB = await scriptRows(b.tenantId);
    expect(ofB).toHaveLength(3);
    await deleteTenant(tenantId);
    expect(await scriptRows(tenantId)).toEqual([]);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await scriptRows(b.tenantId)).toEqual(ofB);
  });

  it('deletes the OAuth states of the tenant (TOAUS01) and keeps those of B', async () => {
    const subdomain = unique('xo');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('o')}@example.test`],
    });
    const state = (owner: string, label: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.oauth_states (state_hash, tenant_id, connection_id, code_verifier_box)
           values ($1, $2::uuid, $3::uuid, '{"v": 1}'::jsonb)`,
          [createHash('sha256').update(`${label}-${newId()}`).digest('hex'), owner, newId()],
        ),
      );
    await state(tenantId, 'a1');
    await state(tenantId, 'a2');
    await state(b.tenantId, 'b');
    const statesOfB = () =>
      withConn('migrator', 'platform', (c) =>
        c.query('select x::text as r from platform.oauth_states x where x.tenant_id = $1::uuid', [
          b.tenantId,
        ]),
      );
    const before = await statesOfB();
    expect(before).toHaveLength(1);
    await deleteTenant(tenantId);
    expect(await platformCount('platform.oauth_states where tenant_id = $1::uuid', tenantId)).toBe(
      0,
    );
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await statesOfB()).toEqual(before);
  });

  it('deletes the API key hours of the tenant (T09AS01) and keeps those of B', async () => {
    const subdomain = unique('xk');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('k')}@example.test`],
    });
    const hour = (owner: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.api_key_hours (tenant_id, key_id, hour, calls)
           values ($1::uuid, $2::uuid, date_trunc('hour', now(), 'UTC'), 1)`,
          [owner, newId()],
        ),
      );
    await hour(tenantId);
    await hour(tenantId);
    await hour(b.tenantId);
    const hoursOfB = () =>
      withConn('migrator', 'platform', (c) =>
        c.query('select x::text as r from platform.api_key_hours x where x.tenant_id = $1::uuid', [
          b.tenantId,
        ]),
      );
    const before = await hoursOfB();
    expect(before).toHaveLength(1);
    await deleteTenant(tenantId);
    expect(await platformCount('platform.api_key_hours where tenant_id = $1::uuid', tenantId)).toBe(
      0,
    );
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await hoursOfB()).toEqual(before);
  });

  it('exports and deletes the portal names of the tenant (T20ES01) and keeps those of B', async () => {
    const subdomain = unique('xp');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('p')}@example.test`],
    });
    const portalName = (owner: string, label: string, status: 'pending' | 'active') =>
      withConn('migrator', 'platform', async (c) => {
        const hostname = `${label}.${unique('pd')}.example.test`;
        await c.query(
          `insert into platform.portal_domains (hostname, tenant_id, status, verified_at)
           values ($1, $2::uuid, $3, case when $3 = 'active' then now() end)`,
          [hostname, owner, status],
        );
        return hostname;
      });
    const ofA = [
      await portalName(tenantId, 'shop', 'active'),
      await portalName(tenantId, 'help', 'pending'),
    ].sort();
    await portalName(b.tenantId, 'b', 'active');
    const namesOfB = () =>
      withConn('migrator', 'platform', (c) =>
        c.query('select x::text as r from platform.portal_domains x where x.tenant_id = $1::uuid', [
          b.tenantId,
        ]),
      );
    const before = await namesOfB();
    expect(before.length).toBeGreaterThan(0);

    const { entries } = await downloaded(tenantId, subdomain);
    const manifest = JSON.parse(entries.get('manifest.json')?.toString('utf8') ?? '{}') as {
      counts: Record<string, number>;
    };
    expect(manifest.counts['platform.portal_domains']).toBe(2);
    const exported = lines(entries.get('platform/portal_domains.jsonl'));
    expect(exported.map((r) => r.hostname)).toEqual(ofA);
    expect(exported.map((r) => r.tenant_id)).toEqual([tenantId, tenantId]);

    await deleteTenant(tenantId);
    expect(
      await platformCount('platform.portal_domains where tenant_id = $1::uuid', tenantId),
    ).toBe(0);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await namesOfB()).toEqual(before);
  });

  it('deletes the advertising pacing and alarm rows of the tenant (TADHS06) and keeps those of B', async () => {
    const { tenantId } = await seedTenant({
      subdomain: unique('xa'),
      plan: 'standard',
      users: [`${unique('a')}@example.test`],
    });
    const seed = (owner: string) =>
      withConn('migrator', 'platform', async (c) => {
        for (const platform of ['google', 'amazon']) {
          // In the future, so that no call of another test file cleans the window up.
          await c.query(
            `insert into platform.ads_pace_tenants (platform, window_start, tenant_id, used)
             values ($1, now() + interval '1 day', $2::uuid, 1)`,
            [platform, owner],
          );
          await c.query(
            `insert into platform.ads_alarms (platform, tenant_id, day, code)
             values ($1, $2::uuid, current_date, 'wrong_account')`,
            [platform, owner],
          );
        }
      });
    await seed(tenantId);
    await seed(b.tenantId);
    const rowsOf = (owner: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `select x::text as r from platform.ads_pace_tenants x where x.tenant_id = $1::uuid
            union all
           select x::text from platform.ads_alarms x where x.tenant_id = $1::uuid
            order by 1`,
          [owner],
        ),
      );
    expect(await rowsOf(tenantId)).toHaveLength(4);
    const ofB = await rowsOf(b.tenantId);
    expect(ofB).toHaveLength(4);
    await deleteTenant(tenantId);
    expect(await rowsOf(tenantId)).toEqual([]);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await rowsOf(b.tenantId)).toEqual(ofB);
  });

  it('leaves the manager credentials of the platform alone (TADHS07): they belong to no tenant', async () => {
    const release = await withManagerRows();
    try {
      const rows = () =>
        withConn('migrator', 'platform', (c) =>
          c.query('select xmin::text as version, x::text as r from platform.ads_managers x'),
        );
      const { tenantId } = await seedTenant({
        subdomain: unique('xg'),
        plan: 'standard',
        users: [`${unique('g')}@example.test`],
      });
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.ads_managers (platform, external_id, state)
           values ('google', '1234567890', 'received')`,
        ),
      );
      const before = await rows();
      expect(before).toHaveLength(1);
      await deleteTenant(tenantId);
      expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
      expect(await rows()).toEqual(before);
    } finally {
      await release();
    }
  }, 120_000);

  it('deletes the Calendly routes of the tenant (TSCHS03b) and keeps those of B', async () => {
    const subdomain = unique('xs');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('s')}@example.test`],
    });
    const route = (owner: string, key: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.schedule_hook_routes (kind, external_id, tenant_id, connection_id)
           values ('calendly', $1, $2::uuid, $3::uuid)`,
          [key, owner, newId()],
        ),
      );
    await route(tenantId, `sroute-${tenantId}-1`);
    await route(tenantId, `sroute-${tenantId}-2`);
    await route(b.tenantId, `sroute-${b.tenantId}`);
    const routesOfB = () =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          'select x::text as r from platform.schedule_hook_routes x where x.tenant_id = $1::uuid',
          [b.tenantId],
        ),
      );
    const before = await routesOfB();
    expect(before).toHaveLength(1);
    await deleteTenant(tenantId);
    expect(
      await platformCount('platform.schedule_hook_routes where tenant_id = $1::uuid', tenantId),
    ).toBe(0);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await routesOfB()).toEqual(before);
  });

  it('deletes the test index and the off switch of the tenant (TAB1S03) and keeps those of B', async () => {
    const { tenantId } = await seedTenant({
      subdomain: unique('xt'),
      plan: 'standard',
      users: [`${unique('t')}@example.test`],
    });
    // A switch of no tenant: a kind that no code registers, so it switches nothing off.
    const kindScope = `kind:export_delete.${newId()}`.replaceAll('-', '');
    const switchOff = (scope: string, owner: string | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
           values ($1, $2::uuid, true, 'off for a test', $3::uuid)`,
          [scope, owner, newId()],
        ),
      );
    const indexRow = (owner: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
           values ($1::uuid, $2::uuid, 'test.kind', 'running', 2)`,
          [owner, newId()],
        ),
      );
    const rowsOf = async (owner: string) =>
      (
        await withConn('migrator', 'platform', (c) =>
          c.query<{ r: string }>(
            `select 'index:' || x::text as r from platform.experiment_index x
              where x.tenant_id = $1::uuid
             union all
             select 'switch:' || x::text from platform.experiment_switches x
              where x.tenant_id = $1::uuid
             order by 1`,
            [owner],
          ),
        )
      ).map((row) => row.r);
    await switchOff(kindScope, null);
    try {
      for (const owner of [tenantId, b.tenantId]) {
        await switchOff(`tenant:${owner}`, owner);
        await indexRow(owner);
      }
      await indexRow(tenantId);
      expect(await rowsOf(tenantId)).toHaveLength(3);
      const ofB = await rowsOf(b.tenantId);
      expect(ofB).toHaveLength(2);
      await deleteTenant(tenantId);
      expect(await rowsOf(tenantId)).toEqual([]);
      expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
      expect(await rowsOf(b.tenantId)).toEqual(ofB);
      const kept = await withConn('migrator', 'platform', (c) =>
        c.query('select scope from platform.experiment_switches where scope = $1', [kindScope]),
      );
      expect(kept).toEqual([{ scope: kindScope }]);
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.experiment_switches where scope = $1', [kindScope]),
      );
    }
  });

  it('leaves no index row that was written while the tenant was deleted (TAB1S08c)', async () => {
    const seed = () =>
      seedTenant({
        subdomain: unique('xr'),
        plan: 'standard',
        users: [`${unique('r')}@example.test`],
      });
    const rowsOf = (tenantId: string) =>
      platformCount('platform.experiment_index where tenant_id = $1::uuid', tenantId);
    /** Waits until a call waits for the connection `pid`. */
    const somebodyWaitsFor = (pid: unknown) =>
      expect
        .poll(
          () =>
            withConn('migrator', 'platform', async (c) => {
              const [row] = await c.query<{ n: number }>(
                `select count(*)::int as n from pg_stat_activity
                  where $1::int = any(pg_blocking_pids(pid))`,
                [pid],
              );
              return row?.n ?? 0;
            }),
          { timeout: 20_000, interval: 20 },
        )
        .toBeGreaterThan(0);

    // A move was committed just before the purge, and its index row is on its way.
    const { tenantId } = await seed();
    await withConn('client', 'platform', async (c) => {
      const [own] = await c.query('select pg_backend_pid() as pid');
      await c.query('begin');
      await c.query(
        `select platform_api.experiment_index_put($1::uuid, $2::uuid, 'test.kind', 'running', null, 2)`,
        [tenantId, newId()],
      );
      const deleting = deleteTenant(tenantId);
      deleting.catch(() => {});
      await somebodyWaitsFor(own?.pid);
      await c.query('commit');
      await deleting;
    });
    expect(await rowsOf(tenantId)).toBe(0);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);

    // One that comes while the deletion is not committed waits, and is refused.
    const { tenantId: next } = await seed();
    let put: Promise<unknown> = Promise.resolve();
    await deleteTenant(next, async (tx) => {
      const [own] = await tx.query('select pg_backend_pid() as pid');
      put = platformApi('client').experiment_index_put(
        next,
        newId(),
        'test.kind',
        'running',
        null,
        2,
      );
      put.catch(() => {});
      await somebodyWaitsFor(own?.pid);
    });
    await expect(put).rejects.toMatchObject({ code: 'TENANT_NOT_FOUND' });
    expect(await rowsOf(next)).toBe(0);
  });

  it('deletes the due runs of advertising of the tenant (TADSS05a) and keeps those of B', async () => {
    const { tenantId } = await seedTenant({
      subdomain: unique('xa'),
      plan: 'standard',
      users: [`${unique('a')}@example.test`],
    });
    // Far ahead, so that no claim of the shared database names them.
    for (const [owner, kind] of [
      [tenantId, 'watch'],
      [tenantId, 'figures'],
      [b.tenantId, 'watch'],
    ] as const) {
      await platformApi('client').ads_due_put(owner, kind, '2100-01-01T00:00:00Z');
    }
    const due = (owner: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query('select x::text as r from platform.ads_due x where x.tenant_id = $1::uuid', [
          owner,
        ]),
      );
    const before = await due(b.tenantId);
    expect([(await due(tenantId)).length, before.length]).toEqual([2, 1]);
    await deleteTenant(tenantId);
    expect(await due(tenantId)).toEqual([]);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await due(b.tenantId)).toEqual(before);
  });

  it('deletes the exposure and the failures of advertising of the tenant (TADSS05b) and keeps those of B', async () => {
    const { tenantId } = await seedTenant({
      subdomain: unique('xx'),
      plan: 'standard',
      users: [`${unique('a')}@example.test`],
    });
    await withConn('migrator', 'platform', async (c) => {
      for (const owner of [tenantId, b.tenantId]) {
        await c.query(`insert into platform.ads_exposure values ($1::uuid, 100, 200)`, [owner]);
        // An hour old, so that no breaker of the shared database counts them.
        await c.query(
          `insert into platform.ads_failures (platform, tenant_id, at)
           select 'google', $1::uuid, now() - interval '1 hour' from generate_series(1, 2)`,
          [owner],
        );
      }
    });
    const held = (owner: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `select x::text as r from platform.ads_exposure x where x.tenant_id = $1::uuid
           union all select x::text from platform.ads_failures x where x.tenant_id = $1::uuid
           order by 1`,
          [owner],
        ),
      );
    const before = await held(b.tenantId);
    expect([(await held(tenantId)).length, before.length]).toEqual([3, 3]);
    await deleteTenant(tenantId);
    expect(await held(tenantId)).toEqual([]);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await held(b.tenantId)).toEqual(before);
  });

  describe('the routes of advertising of the tenant (TADSS05c)', () => {
    const put = (key: string, tenantId: string) =>
      `select platform_api.ads_route_put('google', 'account', '${key}', '${tenantId}', '${newId()}',
         '${newId()}', null) as answer`;
    const routesOf = (tenantId: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          'select external_id, x::text as r from platform.ads_routes x where tenant_id = $1::uuid order by 1',
          [tenantId],
        ),
      );
    const rowsOfKey = (key: string) =>
      platformCount('platform.ads_routes where external_id = $1', key);
    const fresh = () =>
      seedTenant({
        subdomain: unique('xr'),
        plan: 'standard',
        users: [`${unique('r')}@example.test`],
      });
    it('go with it, held, released and kept; those of B stay', async () => {
      const { tenantId } = await fresh();
      const [held, gone, kept] = [unique('held'), unique('gone'), unique('kept')];
      const claim = newId();
      const api = platformApi('client');
      for (const key of [held, gone, kept]) {
        await api.ads_route_put('google', 'account', key, tenantId, newId(), claim, null);
      }
      await api.ads_route_remove('google', 'account', gone, tenantId, claim, null);
      await api.ads_route_remove('google', 'account', kept, tenantId, claim, null, { keep: true });
      await api.ads_route_put('google', 'account', unique('b'), b.tenantId, newId(), claim, null);
      const before = await routesOf(b.tenantId);
      expect([(await routesOf(tenantId)).length, before.length]).toEqual([3, 1]);
      await deleteTenant(tenantId);
      expect(await routesOf(tenantId)).toEqual([]);
      expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
      expect(await routesOf(b.tenantId)).toEqual(before);
    });

    it('a claim open when the deletion comes is waited for, and its route goes too', async () => {
      const { tenantId } = await fresh();
      const key = unique('first');
      let deleting: Promise<unknown> | undefined;
      await withConn('client', 'platform', async (c) => {
        const pid = await backendOf(c);
        await c.query('begin');
        expect(await c.query(put(key, tenantId))).toEqual([{ answer: 'new' }]);
        deleting = deleteTenant(tenantId);
        await untilOneWaitsFor(pid);
        await c.query('commit');
      });
      await deleting;
      expect(await rowsOfKey(key)).toBe(0);
      expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    });

    it('a claim that comes during the deletion waits and finds no tenant', async () => {
      const { tenantId } = await fresh();
      const key = unique('second');
      let claiming: Promise<string> | undefined;
      await deleteTenant(tenantId, async (tx) => {
        claiming = withConn('client', 'platform', (c) =>
          c.query(put(key, tenantId)).then(
            () => 'claimed',
            (e: Error) => e.message,
          ),
        );
        await untilOneWaitsFor(await backendOf(tx));
      });
      expect(await claiming).toBe('TENANT_NOT_FOUND');
      expect(await rowsOfKey(key)).toBe(0);
    });
  });

  describe('what advertising writes beside the deletion of its tenant (TADSS05c)', () => {
    /** A tenant with a row in `platform.tenants` alone: no sign-in row makes two deletions wait. */
    async function bareTenant(): Promise<string> {
      const id = newId();
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
           select $1::uuid, 'Beside', $2, 'active', region, database_id, plan_key
             from platform.tenants where id = $3::uuid`,
          [id, unique('xb'), b.tenantId],
        ),
      );
      return id;
    }
    const due = (kind: string) =>
      `select platform_api.ads_due_put($1::uuid, '${kind}', '2100-01-01T00:00:00Z')::text as answer`;
    // Exactly 0 needs no ceiling, which the shared database must not have.
    const exposure = 'select platform_api.ads_exposure_put($1::uuid, 0, true)::text as answer';
    const budget = 'select platform_api.ads_budget_note($1::uuid, 5)::text as answer';
    const failure = `select platform_api.ads_failure_note('google', $1::uuid, null)::text as answer`;
    // The oldest of the shared database, so that the next note is sure to clear it away.
    const oldFailure = `insert into platform.ads_failures (platform, tenant_id, at)
                        values ('meta', $1::uuid, '2000-01-01T00:00:00Z')`;
    const run = (name: string) =>
      `select platform_api.ads_due_${name}($1::uuid, 'watch'${name === 'done' ? ", '2100-01-01T00:00:00Z'" : ''})::text as answer`;
    const ROUTE = `'google', 'account', 'beside-' || $1::uuid::text`;
    const route = `select platform_api.ads_route_put(${ROUTE}, $1::uuid, $1::uuid, $1::uuid, null) as answer`;
    const release = `select platform_api.ads_route_remove(${ROUTE}, $1::uuid, $1::uuid, null)::text as answer`;
    const oldRoute = `insert into platform.ads_routes
        (platform, kind, external_id, tenant_id, account_id, claim_id, claimed_at, held_since, released_at)
      values (${ROUTE}, $1::uuid, $1::uuid, $1::uuid, now() - interval '200 days',
              now() - interval '200 days', now() - interval '101 days')`;
    const clearing = 'select platform_api.ads_routes_clear($1::uuid, null)::text as answer';
    /** What the call answers; the message when it is refused. */
    const answerOf = (c: SqlRunner, text: string, tenantId: string): Promise<string> =>
      c.query(text, [tenantId]).then(
        (rows) => String(rows[0]?.answer),
        (e: Error) => e.message,
      );
    const leftOf = (tenantId: string) =>
      platformCount(
        `(select tenant_id from platform.ads_due union all select tenant_id from platform.ads_exposure
          union all select tenant_id from platform.ads_failures
          union all select tenant_id from platform.ads_routes
          union all select id from platform.tenants) x where x.tenant_id = $1::uuid`,
        tenantId,
      );

    interface Beside {
      /** What is there before, committed. */
      before?: string;
      call: string;
      answer: string;
      /** What it answers when the tenant is gone. */
      gone: string;
      /** It needs only a row that is there, not the tenant: it need not wait for the deletion. */
      rowOnly?: true;
    }
    const NO_TENANT = 'TENANT_NOT_FOUND';
    // Every function of advertising that writes a row the deletion deletes; `ads_due_tenants` has
    // no place here, because it claims rows of other tenants of the shared database.
    const CALLS: Record<string, Beside> = {
      'a wake-up': { call: due('watch'), answer: '', gone: NO_TENANT },
      'a wake-up of a row that is there': {
        before: due('watch'),
        call: due('watch'),
        answer: '',
        gone: NO_TENANT,
        rowOnly: true,
      },
      'the begin of a run': {
        before: due('watch'),
        call: run('begin'),
        answer: '',
        gone: '',
        rowOnly: true,
      },
      'the end of a run': { call: run('done'), answer: '', gone: NO_TENANT },
      'the end of a run of a row that is there': {
        before: due('watch'),
        call: run('done'),
        answer: '',
        gone: NO_TENANT,
        rowOnly: true,
      },
      'an exposure': { call: exposure, answer: 'true', gone: 'false' },
      'an exposure of a row that is there': {
        before: exposure,
        call: exposure,
        answer: 'true',
        gone: 'false',
        rowOnly: true,
      },
      'a budget': { call: budget, answer: '', gone: '' },
      'a budget of a row that is there': {
        before: exposure,
        call: budget,
        answer: '',
        gone: '',
        rowOnly: true,
      },
      'a failure': { call: failure, answer: 'false', gone: 'false' },
      'a failure of a tenant with one older than a day (TADS-F4)': {
        before: oldFailure,
        call: failure,
        answer: 'false',
        gone: 'false',
      },
      'a claim of a route': { call: route, answer: 'new', gone: NO_TENANT },
      'a claim of a route the tenant holds': {
        before: route,
        call: route,
        answer: 'held',
        gone: NO_TENANT,
      },
      'a release of a route': {
        before: route,
        call: release,
        answer: 'true',
        gone: 'false',
        rowOnly: true,
      },
      'a clearing of old routes': {
        before: oldRoute,
        call: clearing,
        answer: '1',
        gone: '0',
        rowOnly: true,
      },
    };
    const asOwner = (text: string, tenantId: string) =>
      withConn('migrator', 'platform', (c) => c.query(text, [tenantId]));
    const deletionOf = (tenantId: string): Promise<string> =>
      deleteTenant(tenantId).then(
        () => 'deleted',
        (e: Error) => e.message,
      );

    it.each(Object.entries(CALLS))(
      '%s, open when the deletion comes, is waited for and goes too',
      async (_name, { before, call, answer }) => {
        const tenantId = await bareTenant();
        if (before) await asOwner(before, tenantId);
        let deleting: Promise<string> | undefined;
        await withConn('client', 'platform', async (c) => {
          const pid = await backendOf(c);
          await c.query('begin');
          expect(await answerOf(c, call, tenantId)).toBe(answer);
          deleting = deletionOf(tenantId);
          await untilOneWaitsFor(pid);
          await c.query('commit');
        });
        expect(await deleting).toBe('deleted');
        expect(await leftOf(tenantId)).toBe(0);
      },
    );

    it.each(Object.entries(CALLS))(
      '%s, asked for when the deletion has locked the tenant and not yet deleted the rows: both end',
      async (_name, { before, call, answer, gone, rowOnly }) => {
        const tenantId = await bareTenant();
        let deleting: Promise<string> | undefined;
        let calling: Promise<string> | undefined;
        let ended = 0;
        await withConn('migrator', 'platform', async (holder) => {
          // The first row the deletion comes to is held, so it stands there.
          await holder.query(due('leads'), [tenantId]);
          if (before) await holder.query(before, [tenantId]);
          const pid = await backendOf(holder);
          await holder.query('begin');
          await holder.query(
            `select 1 from platform.ads_due where tenant_id = $1::uuid and kind = 'leads' for update`,
            [tenantId],
          );
          deleting = deletionOf(tenantId);
          await untilOneWaitsFor(pid);
          calling = withConn('client', 'platform', (c) => answerOf(c, call, tenantId)).finally(
            () => {
              ended += 1;
            },
          );
          await expect
            .poll(async () => (await waitingBehind(pid)) + ended, { interval: 20, timeout: 4000 })
            .toBe(2);
          await holder.query('commit');
        });
        expect([await deleting, await calling]).toEqual(['deleted', rowOnly ? answer : gone]);
        expect(await leftOf(tenantId)).toBe(0);
      },
    );

    it.each(Object.entries(CALLS))(
      '%s, asked for when the rows are deleted, leaves nothing',
      async (_name, { before, call, gone }) => {
        const tenantId = await bareTenant();
        if (before) await asOwner(before, tenantId);
        let calling: Promise<string> | undefined;
        let ended = 0;
        await deleteTenant(tenantId, async (tx) => {
          const pid = await backendOf(tx);
          calling = withConn('client', 'platform', (c) => answerOf(c, call, tenantId)).finally(
            () => {
              ended += 1;
            },
          );
          await expect
            .poll(async () => (await waitingBehind(pid)) + ended, { interval: 20, timeout: 4000 })
            .toBe(1);
        });
        expect(await calling).toBe(gone);
        expect(await leftOf(tenantId)).toBe(0);
      },
    );

    it('two deletions of one tenant at once, with a wake-up between them, both end', async () => {
      const tenantId = await bareTenant();
      const settled: string[] = [];
      const watched = (name: string, work: Promise<unknown>) =>
        work.then(
          () => settled.push(name),
          (e: Error) => settled.push(`${name}: ${e.message}`),
        );
      const works: Promise<unknown>[] = [];
      await withConn('migrator', 'platform', async (holder) => {
        // Holds the first deletion in the middle, at the tenant's exposure.
        await holder.query('insert into platform.ads_exposure values ($1::uuid, 0, 0)', [tenantId]);
        const pid = await backendOf(holder);
        await holder.query('begin');
        await holder.query(
          'select 1 from platform.ads_exposure where tenant_id = $1::uuid for update',
          [tenantId],
        );
        /** Waits until every work but those that ended waits, directly or not, for the holder. */
        const untilAllWait = () =>
          expect
            .poll(async () => (await waitingBehind(pid)) + settled.length, {
              interval: 20,
              timeout: 4000,
            })
            .toBe(works.length);
        works.push(watched('first deletion', deleteTenant(tenantId)));
        await untilAllWait();
        works.push(
          watched(
            'wake-up',
            withConn('client', 'platform', (c) => c.query(due('figures'), [tenantId])),
          ),
        );
        await untilAllWait();
        works.push(watched('second deletion', deleteTenant(tenantId)));
        await untilAllWait();
        await holder.query('commit');
      });
      await Promise.all(works);
      expect([...settled].sort()).toEqual([
        'first deletion',
        'second deletion',
        'wake-up: TENANT_NOT_FOUND',
      ]);
      expect(await leftOf(tenantId)).toBe(0);
    });
  });
});
