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
import { type DbTarget, platformApi, type RevenueRowInput } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections, pollUntil, withConn } from '@erp/db/testing';
import { createLocalObjectStore, type LocalObjectStore } from '@erp/server/adapters';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { withManagerRows } from '../../../db/test/ads-managers-lock.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import {
  createExportRunner,
  PLATFORM_COLUMNS_LEFT_OUT,
  PLATFORM_TABLES,
} from '../../src/lifecycle/export.ts';
import { TENANT_COLUMNS } from '../../src/lifecycle/export-columns.ts';
import { createOperation, getOperation } from '../../src/lifecycle/operations.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';
import { deleteTenant } from '../../src/procedures/delete.ts';
import { requestRun } from '../../src/restore/engine.ts';
import {
  ADMIN_TEST_HOST,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import { exportFile, lines, tableEntries, tableLines, untar } from './archive.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
useOwnDatabase();
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
const app = staffApp();
const TARGET: DbTarget = 'tenant';
/** The staff member who wrote the note of the overrides; no archive names either. */
const STAFF_NOTE_BY = newId();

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
/**
 * TIMPS1: what an import staged, of kind `transient`: read again from the customer's own files or
 * the connected source, so the archive leaves it out (docs/design/part-40-core.md section 3).
 */
const STAGING = ['intake_objects', 'intake_rows', 'intake_keys', 'intake_source_info'];
/** The ids noted while a type moves to its own table (part 33, `transient`): left out too. */
const MOVE_NOTES = ['record_type_move_dirty'];
/** Stored totals and the record versions they counted (TS9B), derived from the records: left out. */
const TOTALS = ['totals_rollup_rows', 'totals_rollup_members'];
/** The assistant's turns of the last day hold what a user typed (TAS1): left out. */
const TURNS = ['assistant_turns'];
/** The hashes of private links to a website's version (TWS1, `transient`): left out too. */
const PREVIEWS = ['site_previews'];
/** Page views not yet made visits of (TWS3, `transient`): working rows of at most 25 hours. */
const BEACONS = ['site_beacons'];
/** Kept voice recordings are the speaker's alone (TAS3S05, voice-recordings.test.ts). */
const SPEAKERS_OWN = ['voice_recordings'];
/** Who has a personal layer, how they arranged the app, and their own pages (part 47): the archive tells nobody. */
const MEMBERS_OWN = ['personal_users', 'personal_layouts', 'personal_pages'];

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
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, override_reason, override_by, override_at)
       values ($1, 'a note of staff', $2::uuid, now())`,
      [tenantId, STAFF_NOTE_BY],
    );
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
  let knowCustomer: (tenant: Tenant) => void;

  beforeAll(async () => {
    mock = await startStripeMock({ port: 0 });
    // Closing asks Stripe about the subscription; that it has none is only believed of a customer it knows.
    knowCustomer = ({ stripeCustomerId: id }) =>
      void (mock.state as unknown as { customers: Map<string, unknown> }).customers.set(id, {
        id,
        object: 'customer',
      });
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
    // T12HS13: the tenant is told once the file is whole, so the one row and the one event of that
    // are not in the file.
    const told = await withConn('migrator', TARGET, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query(
        `select (select count(*)::int from tenant.audit_log
                  where tenant_id = $1::uuid and action = 'tenant.exported' and request_id = $2) as log,
                (select count(*)::int from tenant.outbox
                  where tenant_id = $1::uuid and topic = 'tenant.exported'
                    and payload->>'operationId' = $2) as events`,
        [tenantId, json.operationId],
      );
      await c.query('rollback');
      return rows[0];
    });
    expect(told).toEqual({ log: 1, events: 1 });
    all.audit_log = (all.audit_log as number) - 1;
    all.outbox = (all.outbox as number) - 1;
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
    const left = [
      ...DERIVED,
      ...STAGE,
      ...STAGING,
      ...MOVE_NOTES,
      ...TOTALS,
      ...TURNS,
      ...SPEAKERS_OWN,
      ...MEMBERS_OWN,
      ...PREVIEWS,
      ...BEACONS,
      UNUSED[layout],
    ];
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

    // Every platform row has the columns named for it and no other; what staff wrote is nowhere.
    for (const { table, columns } of PLATFORM_TABLES) {
      for (const row of lines(entries.get(`platform/${table}.jsonl`))) {
        expect(Object.keys(row).sort(), table).toEqual([...columns].sort());
      }
    }
    // The same for every table of the tenant: each has a row here (`export-columns.ts`).
    for (const [table, columns] of Object.entries(TENANT_COLUMNS)) {
      if (table === UNUSED.legacy) continue;
      const rows = tableLines(entries, table);
      expect(rows.length, table).toBeGreaterThan(0);
      for (const row of rows) {
        expect(Object.keys(row).sort(), table).toEqual(columns.split(' ').sort());
      }
    }
    for (const [name, data] of entries) {
      expect(data.includes('a note of staff'), name).toBe(false);
      expect(data.includes(STAFF_NOTE_BY), name).toBe(false);
    }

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

  it('names every platform column it archives: a new column is left out until somebody decides', async () => {
    for (const { table, columns } of PLATFORM_TABLES) {
      const inDatabase = await withConn('admin', 'platform', (c) =>
        c.query<{ name: string }>(
          `select attname::text as name from pg_attribute
            where attrelid = $1::regclass and attnum > 0 and not attisdropped`,
          [`platform.${table}`],
        ),
      );
      const left = PLATFORM_COLUMNS_LEFT_OUT.filter((c) => c.table === table).map((c) => c.column);
      // Red after a migration added a column: name it in one of the two lists of export.ts.
      expect(inDatabase.map((r) => r.name).sort(), table).toEqual([...columns, ...left].sort());
    }
  });

  /** The ids of the tenant's rows in one of the two record tables, in order. */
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

  it('archives the record table of the tenant’s layout only: records_v2 for a split tenant', async () => {
    const c = await makeTenant('xc', [`${unique('c')}@example.test`], 'split');
    const { entries, manifest } = await archiveOf(c.tenantId, c.subdomain, 'split');
    const live = await idsOf('records_v2', c.tenantId);
    const stale = await idsOf('records', c.tenantId);
    expect(live.length).toBeGreaterThan(0);
    expect(stale.length).toBeGreaterThan(0);
    expect(manifest.counts['tenant.records_v2']).toBe(live.length);
    expect(tableLines(entries, 'records_v2').map((r) => r.id)).toEqual(live);
    const text = [...entries.values()].map((e) => e.toString('latin1')).join('\n');
    for (const id of stale) expect(text, id).not.toContain(id);
  });

  // The other way round is a case of its own: each makes a whole export, about 2 of its 5 seconds.
  it('archives the record table of the tenant’s layout only: no row of records_v2 for a legacy tenant', async () => {
    const { entries: of } = await downloaded(b.tenantId, b.subdomain);
    expect(tableEntries(of, 'records_v2')).toEqual([]);
    expect(tableLines(of, 'records').map((r) => r.id)).toEqual(await idsOf('records', b.tenantId));
    const notLive = await idsOf('records_v2', b.tenantId);
    expect(notLive.length).toBeGreaterThan(0);
    const bText = [...of.values()].map((e) => e.toString('latin1')).join('\n');
    for (const id of notLive) expect(bText, id).not.toContain(id);
  });

  it('holds neither the table of the assistant’s turns nor a word of what was typed in one', async () => {
    const d = await makeTenant('xd', [`${unique('d')}@example.test`]);
    const typed = unique('typed-in-a-turn-');
    const noted = unique('noted-in-a-proposal-');
    await withConn('migrator', TARGET, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [d.tenantId]);
      const turns = await c.query(
        `update tenant.assistant_turns
            set text = $2::text, calls = jsonb_build_array(jsonb_build_object('input', $2::text))
          where tenant_id = $1::uuid returning id`,
        [d.tenantId, typed],
      );
      expect(turns).toHaveLength(1);
      // Control: a word in a table the archive does hold is found by the same search.
      const kept = await c.query(
        `update tenant.ai_proposals set "values" = jsonb_build_object('t', $2::text)
          where tenant_id = $1::uuid returning id`,
        [d.tenantId, noted],
      );
      expect(kept).toHaveLength(1);
      await c.query('commit');
    });
    const { entries } = await archiveOf(d.tenantId, d.subdomain, 'legacy');
    expect([...entries.keys()].filter((k) => k.includes('assistant_turns'))).toEqual([]);
    const said = (names: string[]) => names.map((k) => entries.get(k)?.toString('utf8')).join('\n');
    const text = said([...entries.keys()]);
    expect(text).toContain(noted);
    expect(text).not.toContain(typed);
    // The manifest names the table among those that are left out; nothing else speaks of it.
    const manifest = JSON.parse(said(['manifest.json'])) as { leftOut: unknown[] };
    expect(manifest.leftOut).toContainEqual({ table: 'tenant.assistant_turns', column: null });
    expect(said([...entries.keys()].filter((k) => k !== 'manifest.json'))).not.toContain(
      'assistant_turns',
    );
  });

  /** The rows of one statement as the table owner, `$1` the tenant's id, committed. */
  const asRows = (tenantId: string, sql: string, params: unknown[] = []) =>
    withConn('migrator', TARGET, async (conn) => {
      await conn.query('begin');
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await conn.query<{ id: string }>(sql, [tenantId, ...params]);
      await conn.query('commit');
      return rows;
    });

  it('holds a proposal of the assistant only once a conversation tells of it', async () => {
    const e = await makeTenant('xe', [`${unique('e')}@example.test`]);
    const untold = unique('proposed-in-a-turn-');
    const told = await asRows(
      e.tenantId,
      `select id::text as id from tenant.ai_proposals
        where tenant_id = $1::uuid and conversation_id is not null`,
    );
    expect(told).toHaveLength(1);
    const added = await asRows(
      e.tenantId,
      `insert into tenant.ai_proposals
         (tenant_id, id, user_id, kind, procedure, input, command_id, expires_at, turn_id)
       values ($1::uuid, $2::uuid, $3::uuid, 'action', 'records.create',
               jsonb_build_object('t', $4::text), $5::uuid, now() + interval '1 hour', $6::uuid)
       returning id::text as id`,
      [newId(), newId(), untold, newId(), newId()],
    );
    expect(added).toHaveLength(1);
    const operation = await createOperation(e.tenantId, 'export', { notBefore: new Date() });
    const entries = untar(await exportFile(operation.id));
    const manifest = JSON.parse(String(entries.get('manifest.json')));
    expect(tableLines(entries, 'ai_proposals').map((r) => r.id)).toEqual(told.map((r) => r.id));
    expect(manifest.counts['tenant.ai_proposals']).toBe(1);
    const text = [...entries.values()].map((entry) => entry.toString('latin1')).join('\n');
    expect(text).not.toContain(untold);
    expect(text).not.toContain(String(added[0]?.id));
  });

  it('holds no proposal about a page a member made for themselves, and the others of the conversation', async () => {
    const f = await makeTenant('xf', [`${unique('f')}@example.test`]);
    const own = unique('own-page-by-the-assistant-');
    // Beside the one of the world, which names no procedure.
    const added = await asRows(
      f.tenantId,
      `insert into tenant.ai_proposals
         (tenant_id, id, conversation_id, message_seq, user_id, kind, procedure, input, command_id,
          expires_at)
       select p.tenant_id, gen_random_uuid(), p.conversation_id, p.message_seq, p.user_id, 'action',
              v.procedure, jsonb_build_object('title', v.title), gen_random_uuid(), p.expires_at
         from tenant.ai_proposals p,
              (values ('personal.pages.create', $2::text), ('personal.pages.update', $2::text),
                      ('comments.create', 'a comment')) v (procedure, title)
        where p.tenant_id = $1::uuid
       returning id::text as id, procedure`,
      [own],
    );
    expect(added).toHaveLength(3);
    const operation = await createOperation(f.tenantId, 'export', { notBefore: new Date() });
    const entries = untar(await exportFile(operation.id));
    const procedures = tableLines(entries, 'ai_proposals').map((r) => r.procedure);
    expect(procedures).toHaveLength(2);
    expect(new Set(procedures)).toEqual(new Set([null, 'comments.create']));
    const text = [...entries.values()].map((entry) => entry.toString('latin1')).join('\n');
    expect(text).not.toContain(own);
    expect(text).not.toContain('personal.pages.');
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
    knowCustomer(a);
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

  describe('a closed tenant', () => {
    let far: Tenant;
    let object: { tenantId: string; fileId: string };
    let before: Record<string, number>;
    beforeAll(async () => {
      far = await makeTenant('far', [`${unique('far')}@example.test`]);
      object = { tenantId: far.tenantId, fileId: newId() };
      await store.write({
        ...object,
        bytes: new TextEncoder().encode('kept'),
        contentType: 'text/plain',
      });
      knowCustomer(far);
      const closed = await app.call('tenants.close', { tenantId: far.tenantId }, owner.cookie);
      expect(closed.status).toBe(200);
      before = await tenantCounts(far.tenantId);
    });
    const inRegion = (region: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query('update platform.tenants set region = $2 where id = $1::uuid', [
          far.tenantId,
          region,
        ]),
      );

    // `ca` has no deployment of its own: the one of `na` serves it.
    it.each(['na', 'ca'])(
      'refuses to export or delete a tenant another region serves, before anything is written: %s',
      async (region) => {
        await inRegion(region);
        // Of either kind; the runner's part below leaves two in the first round.
        const operations = 'platform.tenant_operations where tenant_id = $1::uuid';
        const asked = await platformCount(operations, far.tenantId);
        const refused = await del(owner, far.tenantId, far.subdomain);
        expect(refused.status).toBe(409);
        expect(refused.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'other_region' } });
        // Refused by the procedure itself, not by the runner of an operation it wrote first.
        expect(await platformCount(operations, far.tenantId)).toBe(asked);
        // Nobody was asked to count its documents, so no database was opened for it.
        const counts = 'platform.staff_tenant_tasks where tenant_id = $1::uuid';
        expect(await platformCount(counts, far.tenantId)).toBe(0);
        const archive = await exportOf(owner, far.tenantId);
        expect(archive.status).toBe(409);
        expect(archive.headers.get('content-disposition')).toBeNull();
        expect(await archive.json()).toMatchObject({
          json: { code: 'CONFLICT', data: { reason: 'other_region' } },
        });
        // The tenant's own rows too: no log row of a staff member who looked at it.
        expect(await tenantCounts(far.tenantId)).toEqual(before);
        expect(await store.read(object)).not.toBeNull();
        for (const action of ['tenants.delete', 'tenants.export']) {
          expect(await auditRows(action, far.tenantId)).toEqual([]);
        }
        // No operation either, which the lifecycle tick would take up.
        expect(await platformCount(operations, far.tenantId)).toBe(asked);
        const subscriptions = 'auth.subscription where reference_id = $1::uuid';
        expect(await platformCount(subscriptions, far.tenantId)).toBe(1);
        // An operation made in another way (a tool, a release from before) ends the same in its runner.
        for (const kind of ['delete', 'export'] as const) {
          const { id } = await createOperation(far.tenantId, kind, { notBefore: new Date(0) });
          expect(await runOperationInline(id, 8_000)).toBe('failed');
          expect(await getOperation(id)).toMatchObject({ errorCode: 'other_region' });
        }
        // Nor is it restored: its files would all count as missing.
        const restore = requestRun(
          {
            tenantId: far.tenantId,
            at: new Date(Date.now() - 60 * 60_000),
            reason: 'other region',
          },
          { staffId: owner.staffId, requestId: newId(), via: 'api' },
        );
        await expect(restore).rejects.toMatchObject({ kind: 'CONFLICT', code: 'other_region' });
        expect(await tenantCounts(far.tenantId)).toEqual(before);
        expect(await store.read(object)).not.toBeNull();
        expect(await platformCount(subscriptions, far.tenantId)).toBe(1);
      },
    );

    it('exports one of the EU', async () => {
      await inRegion('eu');
      const archive = await exportOf(owner, far.tenantId);
      expect(archive.status).toBe(200);
      await archive.arrayBuffer();
    });

    it('deletes one of the EU', async () => {
      await inRegion('eu');
      // Its planted refund that is `asked` would hold the deletion (TWS9-F1; the case of A below).
      await withConn('migrator', TARGET, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [far.tenantId]);
        await c.query(
          `update tenant.payment_refunds set state = 'failed', updated_at = now()
          where tenant_id = $1::uuid and state = 'asked'`,
          [far.tenantId],
        );
        await c.query('commit');
      });
      expect((await del(owner, far.tenantId, far.subdomain)).status).toBe(200);
      expect(await store.read(object)).toBeNull();
    });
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
    // The planted rows hold a refund that is `asked`: the deletion waits until it is settled.
    const { operationId } = res.data as { operationId: string };
    expect(await runOperationInline(operationId, 20_000)).toBe('queued');
    await withConn('migrator', TARGET, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      const settled = await c.query(
        `update tenant.payment_refunds set state = 'failed', updated_at = now()
          where tenant_id = $1::uuid and state = 'asked' returning id`,
        [a.tenantId],
      );
      await c.query('commit');
      expect(settled.length).toBeGreaterThan(0);
    });
    await withConn('migrator', 'platform', (c) =>
      c.query('update platform.tenant_operations set not_before = now() where id = $1::uuid', [
        operationId,
      ]),
    );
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

  it('exports and deletes the website names of the tenant (TWS1S01) and keeps those of B', async () => {
    const subdomain = unique('xw');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('w')}@example.test`],
    });
    const siteName = (
      owner: string,
      label: string,
      kind: 'subdomain' | 'custom',
      status: 'pending' | 'active',
    ) =>
      withConn('migrator', 'platform', async (c) => {
        const hostname = `${label}.${unique('sd')}.example.test`;
        await c.query(
          `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, verified_at)
           values ($1, $2::uuid, $3::uuid, $4, $5, case when $5 = 'active' then now() end)`,
          [hostname, owner, newId(), kind, status],
        );
        return hostname;
      });
    const ofA = [
      await siteName(tenantId, 'shop', 'subdomain', 'active'),
      await siteName(tenantId, 'help', 'custom', 'pending'),
    ].sort();
    await siteName(b.tenantId, 'b', 'custom', 'active');
    const namesOfB = () =>
      withConn('migrator', 'platform', (c) =>
        c.query('select x::text as r from platform.site_domains x where x.tenant_id = $1::uuid', [
          b.tenantId,
        ]),
      );
    const before = await namesOfB();
    expect(before.length).toBeGreaterThan(0);

    const { entries } = await downloaded(tenantId, subdomain);
    const manifest = JSON.parse(entries.get('manifest.json')?.toString('utf8') ?? '{}') as {
      counts: Record<string, number>;
    };
    expect(manifest.counts['platform.site_domains']).toBe(2);
    const exported = lines(entries.get('platform/site_domains.jsonl'));
    expect(exported.map((r) => r.hostname)).toEqual(ofA);
    expect(exported.map((r) => r.tenant_id)).toEqual([tenantId, tenantId]);

    await deleteTenant(tenantId);
    expect(await platformCount('platform.site_domains where tenant_id = $1::uuid', tenantId)).toBe(
      0,
    );
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await namesOfB()).toEqual(before);
  });

  it('deletes what staff see of the websites of the tenant (TWS12S01), exports none of it, and keeps B’s', async () => {
    const subdomain = unique('xs');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('s')}@example.test`],
    });
    // The same site id in both tenants: the tenant is part of the key.
    const siteId = newId();
    const code = `k${unique('stopped').replaceAll('-', '_')}`;
    for (const owner of [tenantId, b.tenantId]) {
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.site_states
             (tenant_id, site_id, status, stopped_code, flagged, read_at)
           values ($1::uuid, $2::uuid, 'stopped', $3, true, now())`,
          [owner, siteId, code],
        ),
      );
    }
    const copiesOfB = () =>
      withConn('migrator', 'platform', (c) =>
        c.query('select x::text as r from platform.site_states x where x.tenant_id = $1::uuid', [
          b.tenantId,
        ]),
      );
    const before = await copiesOfB();
    expect(before).toHaveLength(1);

    // The archive goes to the customer, and the rows say what staff look at.
    const { entries } = await downloaded(tenantId, subdomain);
    expect(entries.size).toBeGreaterThan(1);
    for (const [name, bytes] of entries) {
      expect(name).not.toContain('site_states');
      expect(bytes.includes(code) || bytes.includes('site_states'), name).toBe(false);
    }

    await deleteTenant(tenantId);
    expect(await platformCount('platform.site_states where tenant_id = $1::uuid', tenantId)).toBe(
      0,
    );
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await copiesOfB()).toEqual(before);
  });

  it('deletes what visitors reported of the websites of the tenant (TWS12S07a), exports none of it, and keeps B’s', async () => {
    const subdomain = unique('xr');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('r')}@example.test`],
    });
    const mark = unique('reported');
    for (const owner of [tenantId, b.tenantId]) {
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.site_reports
             (id, command_id, tenant_id, site_id, version_id, private, page, reason, text, email,
              suspect, new_sender)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, false, 'home', 'fraud', $6, $7,
                   false, true)`,
          [newId(), newId(), owner, newId(), newId(), mark, `${mark}@visitor.example.test`],
        ),
      );
    }
    const reportsOfB = () =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          'select x::text as r from platform.site_reports x where x.tenant_id = $1::uuid and x.text = $2',
          [b.tenantId, mark],
        ),
      );
    const before = await reportsOfB();
    expect(before).toHaveLength(1);

    // The archive goes to the company, which is not told of a report.
    const { entries } = await downloaded(tenantId, subdomain);
    expect(entries.size).toBeGreaterThan(1);
    for (const [name, bytes] of entries) {
      expect(name).not.toContain('site_reports');
      expect(bytes.includes(mark) || bytes.includes('site_reports'), name).toBe(false);
    }

    await deleteTenant(tenantId);
    expect(await platformCount('platform.site_reports where tenant_id = $1::uuid', tenantId)).toBe(
      0,
    );
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await reportsOfB()).toEqual(before);
  });

  it('deletes the numbers of the websites of the tenant (TWS12S07b), exports none of them, and keeps B’s', async () => {
    const subdomain = unique('xm');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('m')}@example.test`],
    });
    const siteId = newId();
    for (const owner of [tenantId, b.tenantId]) {
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.site_measures (tenant_id, site_id, hour, kind, count)
           values ($1::uuid, $2::uuid, date_trunc('hour', now()), 'requests', 7)`,
          [owner, siteId],
        ),
      );
    }
    const numbersOfB = () =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          'select x::text as r from platform.site_measures x where x.tenant_id = $1::uuid and x.site_id = $2::uuid',
          [b.tenantId, siteId],
        ),
      );
    const before = await numbersOfB();
    expect(before).toHaveLength(1);

    const { entries } = await downloaded(tenantId, subdomain);
    expect(entries.size).toBeGreaterThan(1);
    for (const [name, bytes] of entries) {
      expect(name).not.toContain('site_measures');
      expect(bytes.includes(siteId) || bytes.includes('site_measures'), name).toBe(false);
    }

    await deleteTenant(tenantId);
    expect(await platformCount('platform.site_measures where tenant_id = $1::uuid', tenantId)).toBe(
      0,
    );
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await numbersOfB()).toEqual(before);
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

  it('deletes the refused acts of the tenant, with and without a test (TAB3S02a), and no other row', async () => {
    const subdomain = unique('xt');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('t')}@example.test`],
    });
    const kind = `xt.${newId().replaceAll('-', '')}`;
    const NIL = '00000000-0000-0000-0000-000000000000';
    const touch = (owner: string | null, testId: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.experiment_touches
             (kind, test_id, version, code, day, tenant_id, count, last_at)
           values ($1, $2::uuid, 'b', 'floor', '2030-01-07', $3::uuid, 2, now())`,
          [kind, testId, owner],
        ),
      );
    await touch(tenantId, newId());
    // An act without an open test stands under the tenant's id.
    await touch(tenantId, tenantId);
    await touch(b.tenantId, newId());
    await touch(b.tenantId, b.tenantId);
    // The platform's own: a test, and an act without one under the nil uuid.
    await touch(null, newId());
    await touch(null, NIL);
    const others = () =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `select x::text as r from platform.experiment_touches x
            where x.kind = $1 and x.tenant_id is distinct from $2::uuid order by 1`,
          [kind, tenantId],
        ),
      );
    const before = await others();
    expect(before).toHaveLength(4);
    await deleteTenant(tenantId);
    expect(
      await platformCount('platform.experiment_touches where tenant_id = $1::uuid', tenantId),
    ).toBe(0);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await others()).toEqual(before);
  });

  it('deletes the prices staff gave the tenant (TOF3S06), the open one and those that are over, and keeps those of B', async () => {
    const seeded = async () =>
      (
        await seedTenant({
          subdomain: unique('xp'),
          plan: 'standard',
          users: [`${unique('p')}@example.test`],
        })
      ).tenantId;
    const [tenantId, other] = [await seeded(), await seeded()];
    // A line cannot be removed again, nor its plan: one of its own, which no other file is offered.
    const [line, plan] = [newId(), unique('xp_')];
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `insert into platform.plans (key, name, public, status) values ($1, 'Prices given', false, 'retired')`,
        [plan],
      );
      await c.query(
        `select platform_api.plan_price_add(
           $1::uuid, $2, 'us', false, 'EUR', 900, 'month', 'exclusive', null)`,
        [line, plan],
      );
      await c.query('select platform_api.plan_price_ready($1::uuid, $2)', [line, `price_${line}`]);
      for (const owner of [tenantId, other]) {
        await c.query('update platform.tenants set plan_key = $2 where id = $1::uuid', [
          owner,
          plan,
        ]);
        for (const why of ['replaced', null]) {
          const id = newId();
          await c.query(
            `insert into platform.tenant_prices (id, tenant_id, price_id, reason, given_by)
             values ($1::uuid, $2::uuid, $3::uuid, 'Given in a test', $1::uuid)`,
            [id, owner, line],
          );
          await c.query(
            `update platform.tenant_prices set ended_at = now(), ended_why = $2
              where id = $1::uuid and $2::text is not null`,
            [id, why],
          );
        }
      }
    });
    const pricesOf = (owner: string) =>
      platformCount('platform.tenant_prices where tenant_id = $1::uuid', owner);
    expect([await pricesOf(tenantId), await pricesOf(other)]).toEqual([2, 2]);
    await deleteTenant(tenantId);
    expect([await pricesOf(tenantId), await pricesOf(other)]).toEqual([0, 2]);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
  });

  it('deletes the payment accounts of the tenant (TWS9S02), a replaced one too, and keeps those of B', async () => {
    const subdomain = unique('xa');
    const { tenantId } = await seedTenant({
      subdomain,
      plan: 'standard',
      users: [`${unique('a')}@example.test`],
    });
    const account = (owner: string, label: string) => `${label}_${owner.replaceAll('-', '')}`;
    const plant = (owner: string, label: string, state: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.payment_accounts
             (tenant_id, provider, account_id, state, checked_at)
           values ($1::uuid, 'stripe', $2, $3, now())`,
          [owner, account(owner, label), state],
        ),
      );
    const ownerOf = async (owner: string, label: string) =>
      (await platformApi().payment_account_find(account(owner, label)))?.tenantId ?? null;
    await plant(tenantId, 'old', 'closed');
    await plant(tenantId, 'new', 'ready');
    await plant(b.tenantId, 'old', 'closed');
    await plant(b.tenantId, 'new', 'ready');
    for (const label of ['old', 'new']) expect(await ownerOf(tenantId, label)).toBe(tenantId);
    const accountsOfB = () =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `select x::text as r from platform.payment_accounts x where x.tenant_id = $1::uuid
           order by 1`,
          [b.tenantId],
        ),
      );
    const before = await accountsOfB();
    expect(before).toHaveLength(2);
    await deleteTenant(tenantId);
    expect(
      await platformCount('platform.payment_accounts where tenant_id = $1::uuid', tenantId),
    ).toBe(0);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    // The ids are free, so the events route ignores a late event of either account.
    for (const label of ['old', 'new']) {
      expect(await ownerOf(tenantId, label)).toBeNull();
      expect(await ownerOf(b.tenantId, label)).toBe(b.tenantId);
    }
    expect(await accountsOfB()).toEqual(before);
  });

  it('leaves no payment account that was stored while the tenant was deleted (TWS9, closing merge)', async () => {
    const seed = () =>
      seedTenant({
        subdomain: unique('xp'),
        plan: 'standard',
        users: [`${unique('p')}@example.test`],
      });
    const accountsOf = (tenantId: string) =>
      platformCount('platform.payment_accounts where tenant_id = $1::uuid', tenantId);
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

    // An account that is being stored when the deletion begins: the deletion waits, then sees it.
    const { tenantId } = await seed();
    await withConn('client', 'platform', async (c) => {
      const [own] = await c.query('select pg_backend_pid() as pid');
      await c.query('begin');
      await c.query(`select platform_api.payment_account_put($1::uuid, 'stripe', $2)`, [
        tenantId,
        `under_way_${tenantId.replaceAll('-', '')}`,
      ]);
      const deleting = deleteTenant(tenantId);
      deleting.catch(() => {});
      await somebodyWaitsFor(own?.pid);
      await c.query('commit');
      await deleting;
    });
    expect(await accountsOf(tenantId)).toBe(0);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);

    // One that comes while the deletion is not committed waits, and is refused.
    const { tenantId: next } = await seed();
    let put: Promise<unknown> = Promise.resolve();
    await deleteTenant(next, async (tx) => {
      const [own] = await tx.query('select pg_backend_pid() as pid');
      put = platformApi('client').payment_account_put(
        next,
        'stripe',
        `late_${next.replaceAll('-', '')}`,
      );
      put.catch(() => {});
      await somebodyWaitsFor(own?.pid);
    });
    await expect(put).rejects.toMatchObject({ code: 'TENANT_NOT_FOUND' });
    expect(await accountsOf(next)).toBe(0);
  });

  // What a company paid (TAB2S02a, `platform.revenue_entries`): the rows stay without its id.
  describe('what a company paid', () => {
    const SIGNED_UP = new Date('2026-01-01T02:03:04Z');
    /** A tenant whose subscription and oldest signup `revenue_put` finds. */
    async function payingTenant() {
      const { tenantId } = await seedTenant({
        subdomain: unique('xm'),
        plan: 'standard',
        users: [`${unique('m')}@example.test`],
      });
      const [userId, subscription] = [newId(), `sub_${unique('xm')}`];
      await withConn('migrator', 'platform', async (c) => {
        await c.query(
          `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
           values ($1::uuid, 'standard', $2::uuid, $3, 'active')`,
          [newId(), tenantId, subscription],
        );
        await c.query(
          `insert into platform.signups (id, email, user_id, company_name, subdomain, plan_key,
             seats, status, tenant_id, created_at)
           values ($1::uuid, 'm@example.test', $2::uuid, 'Paid', $3, 'standard', 1, 'provisioned',
                   $4::uuid, $5::timestamptz)`,
          [newId(), userId, unique('xm'), tenantId, SIGNED_UP.toISOString()],
        );
      });
      const entry = (
        source: RevenueRowInput['source'],
        invoice: string,
        sourceId = invoice,
      ): RevenueRowInput => ({
        source,
        sourceId,
        line: 'il_1',
        invoice,
        subscription,
        amountMinor: source === 'invoice' ? 4900 : -4900,
        currency: 'EUR',
        paidAt: '2026-01-10T00:00:00Z',
        periodFrom: '2026-01-10T00:00:00Z',
        periodTo: '2026-02-10T00:00:00Z',
      });
      return { tenantId, userId, entry };
    }
    /** The stored rows of these invoices and refunds, by their id. */
    const entriesOf = (...sourceIds: string[]) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `select source_id, tenant_id, user_id, signed_up_at from platform.revenue_entries
            where source_id = any($1::text[]) order by source_id`,
          [sourceIds],
        ),
      );
    const kept = (sourceId: string, userId: string) => ({
      source_id: sourceId,
      tenant_id: null,
      user_id: userId,
      signed_up_at: SIGNED_UP,
    });
    const PUT = 'select * from platform_api.revenue_put($1::text::jsonb)';
    const asJson = (rows: RevenueRowInput[]): string =>
      JSON.stringify(
        rows.map((r) => ({
          source: r.source,
          source_id: r.sourceId,
          line: r.line,
          invoice: r.invoice,
          subscription: r.subscription,
          amount_minor: r.amountMinor,
          currency: r.currency,
          paid_at: r.paidAt,
          period_from: r.periodFrom,
          period_to: r.periodTo,
        })),
      );
    /** Waits until some backend waits for a lock the backend `pid` holds. */
    const blocks = (pid: unknown) =>
      pollUntil(async () => {
        const [row] = await withConn('migrator', 'platform', (c) =>
          c.query(
            `select exists (select 1 from pg_stat_activity x
                             where $1::int = any(pg_blocking_pids(x.pid))) as waits`,
            [pid],
          ),
        );
        return row?.waits === true;
      });

    it('a deleted company keeps what it paid', async () => {
      const x = await payingTenant();
      const y = await payingTenant();
      const [invoice, other] = [`in_${unique('xm')}`, `in_${unique('xm')}`];
      const put = platformApi('client').revenue_put;
      expect(await put([x.entry('invoice', invoice), y.entry('invoice', other)])).toEqual({
        added: 2,
        unknown: 0,
      });
      const [before] = await entriesOf(invoice);
      expect(before).toEqual({ ...kept(invoice, x.userId), tenant_id: x.tenantId });

      await deleteTenant(x.tenantId);
      expect(await platformCount('platform.signups where tenant_id = $1::uuid', x.tenantId)).toBe(
        0,
      );
      expect(await entriesOf(invoice)).toEqual([kept(invoice, x.userId)]);
      expect(await entriesOf(other)).toEqual([{ ...kept(other, y.userId), tenant_id: y.tenantId }]);

      // A late refund still finds its person; a late invoice finds no company.
      const [refund, late] = [`re_${unique('xm')}`, `in_${unique('xm')}`];
      expect(await put([x.entry('refund', invoice, refund), x.entry('invoice', late)])).toEqual({
        added: 1,
        unknown: 1,
      });
      expect(await entriesOf(refund, late)).toEqual([kept(refund, x.userId)]);
      const admin = platformApi('admin');
      expect(await admin.revenue_of([x.userId], [x.tenantId])).toHaveLength(2);
      expect(await admin.revenue_of([], [x.tenantId])).toEqual([]);
      expect(await admin.revenue_workspaces_of([x.userId])).toEqual([
        { userId: x.userId, signedUpAt: SIGNED_UP.toISOString() },
      ]);
    });

    it('rows written while the company is being deleted: the deletion waits for them and empties their id', async () => {
      const x = await payingTenant();
      const invoice = `in_${unique('xm')}`;
      await withConn('client', 'platform', async (c) => {
        const [me] = await c.query('select pg_backend_pid() as pid');
        await c.query('begin');
        const answer = await c.query(PUT, [asJson([x.entry('invoice', invoice)])]);
        expect(answer).toEqual([{ added: 1, unknown: 0 }]);
        const deleting = deleteTenant(x.tenantId);
        // Reported by the `await` below; without this an earlier refusal would be unhandled.
        deleting.catch(() => {});
        try {
          await blocks(me?.pid);
        } finally {
          await c.query('commit');
        }
        await deleting;
      });
      expect(await platformCount('platform.tenants where id = $1::uuid', x.tenantId)).toBe(0);
      expect(await entriesOf(invoice)).toEqual([kept(invoice, x.userId)]);
    });

    it('rows that come while the company is being deleted wait for it: the refund without its id, the invoice not at all', async () => {
      const x = await payingTenant();
      const [invoice, next, refund] = ['in', 'in', 're'].map((k) => `${k}_${unique('xm')}`) as [
        string,
        string,
        string,
      ];
      const put = platformApi('client').revenue_put;
      await put([x.entry('invoice', invoice)]);
      let late: Promise<{ added: number; unknown: number }> | undefined;
      // `beforeCommit` runs when every row of the tenant is gone and nothing is committed yet.
      await deleteTenant(x.tenantId, async (tx) => {
        const [me] = await tx.query('select pg_backend_pid() as pid');
        late = put([x.entry('refund', invoice, refund), x.entry('invoice', next)]);
        late.catch(() => {});
        await blocks(me?.pid);
      });
      expect(await late).toEqual({ added: 1, unknown: 1 });
      expect(await entriesOf(invoice, next, refund)).toEqual([
        kept(invoice, x.userId),
        kept(refund, x.userId),
      ]);
    });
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

  it('leaves no refused act that was counted while the tenant was deleted (TAB3S02c)', async () => {
    const seed = async () =>
      (
        await seedTenant({
          subdomain: unique('xu'),
          plan: 'standard',
          users: [`${unique('u')}@example.test`],
        })
      ).tenantId;
    const rowsOf = (tenantId: string) =>
      platformCount('platform.experiment_touches where tenant_id = $1::uuid', tenantId);

    // The touch first: the deletion waits for it and takes its rows, with a test and without one.
    const tenantId = await seed();
    await withConn('client', 'platform', async (c) => {
      const [own] = await c.query('select pg_backend_pid() as pid');
      await c.query('begin');
      for (const test of [newId(), null]) {
        await c.query(
          `select platform_api.experiment_touch(
             'test.kind', $1::uuid, 'b', 'floor', true, $2::uuid)`,
          [test, tenantId],
        );
      }
      const deleting = deleteTenant(tenantId);
      deleting.catch(() => {});
      await somebodyWaitsFor(own?.pid);
      await c.query('commit');
      await deleting;
    });
    expect(await rowsOf(tenantId)).toBe(0);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);

    // The deletion first: the touch waits, and is refused.
    const next = await seed();
    let touch: Promise<unknown> = Promise.resolve();
    await deleteTenant(next, async (tx) => {
      const [own] = await tx.query('select pg_backend_pid() as pid');
      touch = platformApi('client').experiment_touch(
        'test.kind',
        newId(),
        'b',
        'floor',
        true,
        next,
      );
      touch.catch(() => {});
      await somebodyWaitsFor(own?.pid);
    });
    await expect(touch).rejects.toMatchObject({ code: 'TENANT_NOT_FOUND' });
    expect(await rowsOf(next)).toBe(0);
  });

  it('deletes the automation units, totals and switches of the tenant (TSI1S03, TSI1S07) and keeps those of B and of no tenant', async () => {
    const { tenantId } = await seedTenant({
      subdomain: unique('xa'),
      plan: 'standard',
      users: [`${unique('a')}@example.test`],
    });
    // A made-up key of this case: the tables are shared by every test file.
    const letters = [...unique('')].map((c) => String.fromCharCode(97 + Number.parseInt(c, 16)));
    const key = `t${letters.join('')}.unit`;
    const ZERO = '00000000-0000-0000-0000-000000000000';
    const plant = (text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(text, params));
    const total = (owner: string, day: string) =>
      plant(
        `insert into platform.automation_totals
           (key, number, trial_id, stage, tenant_id, day, seq, units, counted, runs, failures,
            touches, mosts, quiet, figures)
         values ($1, 1, $2::uuid, 0, $3::uuid, $4::text::date, 1, 1, 1, 1, 0, 0, 0, '{}', '{}')`,
        [key, ZERO, owner, day],
      );
    const flag = (scope: string, k: string, owner: string) =>
      plant(
        `insert into platform.automation_switches (scope, key, tenant_id, "freeze")
         values ($1, $2, $3::uuid, true)`,
        [scope, k, owner],
      );
    await total(tenantId, '2026-12-01');
    await total(tenantId, '2026-12-02');
    await total(b.tenantId, '2026-12-01');
    await flag('tenant', '', tenantId);
    await flag('tenant', key, tenantId);
    await flag('tenant', key, b.tenantId);
    await flag('automation', key, ZERO);
    const unitsOf = (owner: string, insert = false) =>
      withConn('migrator', TARGET, async (c) => {
        await c.query(`select set_config('app.tenant_id', $1, false)`, [owner]);
        if (insert) {
          await c.query(
            `insert into tenant.automation_units (tenant_id, key, unit, number)
             values ($1::uuid, $2, 'one', 1), ($1::uuid, $2, 'two', 1)`,
            [owner, key],
          );
        }
        return c.query(
          'select x::text as r from tenant.automation_units x where tenant_id = $1::uuid and key = $2 order by 1',
          [owner, key],
        );
      });
    expect(await unitsOf(tenantId, true)).toHaveLength(2);
    const unitsOfB = await unitsOf(b.tenantId, true);
    const others = () =>
      plant(
        `select x::text as r from platform.automation_totals x
          where x.key = $1 and x.tenant_id <> $2::uuid
         union all
         select x::text from platform.automation_switches x
          where x.key = $1 and x.tenant_id <> $2::uuid
          order by 1`,
        [key, tenantId],
      );
    const before = await others();
    expect(before).toHaveLength(3);
    await deleteTenant(tenantId);
    for (const table of ['automation_totals', 'automation_switches']) {
      expect(await platformCount(`platform.${table} where tenant_id = $1::uuid`, tenantId)).toBe(0);
    }
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await others()).toEqual(before);
    expect(await unitsOf(tenantId)).toEqual([]);
    expect(await unitsOf(b.tenantId)).toEqual(unitsOfB);
  });

  it('leaves no automation totals that were being written while the tenant was deleted (TSI1S03)', async () => {
    const { tenantId } = await seedTenant({
      subdomain: unique('xt'),
      plan: 'standard',
      users: [`${unique('t')}@example.test`],
    });
    const letters = [...unique('')].map((c) => String.fromCharCode(97 + Number.parseInt(c, 16)));
    const key = `t${letters.join('')}.unit`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.automations (key, in_use) values ($1, 1)', [key]);
      await c.query(
        `insert into platform.automation_versions
           (key, number, origin, format, content, sha256, state)
         values ($1, 1, 'code', 1, '{}', $2, 'in_use')`,
        [key, createHash('sha256').update(key).digest('hex')],
      );
    });
    const totals = {
      units: 1,
      counted: 1,
      runs: 1,
      failures: 0,
      touches: 0,
      mosts: 0,
      quiet: {},
      dueAt: null,
      pairs: 0,
      figures: {},
    };
    let deleting: Promise<unknown> = Promise.resolve();
    await withConn('client', 'platform', async (c) => {
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await c.query('begin');
      const [put] = await c.query<{ written: boolean }>(
        `select platform_api.automation_totals_put($1::uuid, $2, 1,
                  '00000000-0000-0000-0000-000000000000', 0, (timezone('UTC', now()))::date, 1,
                  $3::jsonb) as written`,
        [tenantId, key, JSON.stringify(totals)],
      );
      expect(put?.written).toBe(true);
      deleting = deleteTenant(tenantId);
      // Handled here too, so that a failure below does not leave it unhandled.
      deleting.catch(() => {});
      // The deletion has come to the tenant's row, which the call holds.
      await vi.waitFor(
        async () => {
          const [waiting] = await withConn('migrator', 'platform', (w) =>
            w.query<{ n: number }>(
              `select count(*)::int as n from pg_locks l
                where not l.granted and $1::int = any (pg_blocking_pids(l.pid))`,
              [me?.pid],
            ),
          );
          expect(waiting?.n).toBeGreaterThan(0);
        },
        { timeout: 10_000, interval: 50 },
      );
      await c.query('commit');
    });
    await deleting;
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(
      await platformCount('platform.automation_totals where tenant_id = $1::uuid', tenantId),
    ).toBe(0);
  });
});
