// The list of finished deletions outside the databases (chain F, repairs 22): a platform database
// that is put back from a backup brings a deleted tenant back and takes its certificate away; the list
// in the ops store survives that, names the tenant to staff (the rule, `pnpm deletions:check`) and
// never one that is alive or still being deleted; a deletion by staff ends it.
import { gunzipSync } from 'node:zlib';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { createLocalObjectStore } from '@erp/server/adapters';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import '../../src/index.ts';
import { alertText } from '../../src/fleet/text.ts';
import { DELETION_UNDONE_RULE } from '../../src/lifecycle/alert-rules.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { returnedTenants } from '../../src/lifecycle/deleted.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import {
  createLocalOpsStore,
  createS3OpsStore,
  deletionKey,
  type OpsStore,
  opsStore,
} from '../../src/lifecycle/ops-store.ts';
import {
  newTenant,
  operationRow,
  plantAudit,
  platformCount,
  quietly,
  registered,
  runToEnd,
  setStatus,
  storeTenantFile,
  stubStores,
} from './delete-support.ts';
import { fakeS3, tempDir } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const NOW = new Date();
const platform = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const store = (): OpsStore => opsStore() as OpsStore;

async function remove(tenantId: string, options: Parameters<typeof createDeleteRunner>[0] = {}) {
  const op = await createOperation(tenantId, 'delete');
  const runner = createDeleteRunner({
    cancelSubscriptions: false,
    onlyTables: ['file_objects'],
    ...options,
  });
  const { state } = await quietly(() => runToEnd(op.id, { runner }));
  return { id: op.id, state, row: await operationRow(op.id) };
}
const entryOf = async (tenantId: string, operationId: string): Promise<Record<string, unknown>> => {
  const bytes = await store().readDeletion({ tenantId, operationId });
  return JSON.parse(gunzipSync(bytes as Uint8Array).toString());
};
const named = async (tenantIds: string[]) =>
  (await DELETION_UNDONE_RULE.evaluate({ now: NOW, tenantIds })).map((c) => c.subjectId);

beforeAll(() => {
  stubStores();
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => {
  vi.unstubAllEnvs();
});

describe('a deleted tenant that a restore of the platform database brings back', () => {
  it('stands there without its certificate, is named to staff, and is gone after staff delete it again', async () => {
    const { tenantId, subdomain } = await newTenant('dlb');
    const alive = await newTenant('dla', 'active');
    const ids = [tenantId, alive.tenantId];
    const [backup] = await platform(
      'select to_jsonb(t)::text as row from platform.tenants t where id = $1::uuid',
      [tenantId],
    );
    const first = await remove(tenantId);
    expect(first.state).toBe('done');
    expect(await returnedTenants(store(), authDb('admin'), ids)).toEqual({
      listed: 1,
      returned: [],
      uncertified: [],
    });
    expect(await named(ids)).toEqual([]);
    const entry = await entryOf(tenantId, first.id);
    expect(entry).toMatchObject({
      version: 1,
      tenantId,
      operationId: first.id,
      subdomain,
      filesRemoved: 0,
    });
    // When, and what the certificate holds, but nothing of Stripe.
    expect(Math.abs(Date.parse(String(entry.at)) - Date.now())).toBeLessThan(60_000);
    expect(Object.keys(entry).sort()).toEqual(
      'at closedAt filesRemoved name operationId retained rows subdomain tenantId version'.split(
        ' ',
      ),
    );

    // The backup: made before the deletion was asked for, so it knows neither it nor its certificate.
    await platform(
      'insert into platform.tenants select * from jsonb_populate_record(null::platform.tenants, $1::text::jsonb)',
      [backup?.row],
    );
    await platform('delete from platform.deletion_certificates where tenant_id = $1::uuid', [
      tenantId,
    ]);
    await platform('delete from platform.tenant_operations where tenant_id = $1::uuid', [tenantId]);
    await setStatus(tenantId, 'active');
    expect(await returnedTenants(store(), authDb('admin'), ids)).toEqual({
      listed: 1,
      returned: [{ tenantId, subdomain, status: 'active' }],
      uncertified: [tenantId],
    });
    const [condition] = await DELETION_UNDONE_RULE.evaluate({ now: NOW, tenantIds: ids });
    expect(condition).toEqual({
      key: `deletion_undone:${tenantId}`,
      subjectId: tenantId,
      params: { tenantId },
    });
    const { title, body } = alertText('deletion_undone', { tenantId });
    expect(`${title} ${body}`).toContain(tenantId);
    expect(`${title} ${body}`).not.toContain('{{');

    // Nothing deletes it by itself; staff close it and delete it again.
    await setStatus(tenantId, 'closed');
    expect((await remove(tenantId)).state).toBe('done');
    expect(await named(ids)).toEqual([]);
    expect(
      await platformCount('platform.deletion_certificates where tenant_id = $1', tenantId),
    ).toBe(1);
    expect(await returnedTenants(store(), authDb('admin'), ids)).toMatchObject({
      listed: 2,
      returned: [],
      uncertified: [],
    });
  }, 60_000);

  it('is named when the backup holds its own deletion as queued, and only for the tenants asked about', async () => {
    const { tenantId, subdomain } = await newTenant('dle');
    const op = await createOperation(tenantId, 'delete');
    const backup = await Promise.all(
      [
        ['tenants', 'id'],
        ['tenant_operations', 'tenant_id'],
      ].map(async ([table, column]) => {
        const [row] = await platform(
          `select to_jsonb(t)::text as row from platform.${table} t where ${column} = $1::uuid`,
          [tenantId],
        );
        return [table, row?.row] as const;
      }),
    );
    const runner = createDeleteRunner({
      cancelSubscriptions: false,
      onlyTables: ['file_objects'],
    });
    expect((await quietly(() => runToEnd(op.id, { runner }))).state).toBe('done');
    await platform('delete from platform.deletion_certificates where tenant_id = $1::uuid', [
      tenantId,
    ]);
    await platform('delete from platform.tenant_operations where tenant_id = $1::uuid', [tenantId]);
    for (const [table, row] of backup) {
      await platform(
        `insert into platform.${table} select * from jsonb_populate_record(null::platform.${table}, $1::text::jsonb)`,
        [row],
      );
    }
    expect((await operationRow(op.id))?.state).toBe('queued');
    expect(await returnedTenants(store(), authDb('admin'), [tenantId])).toEqual({
      listed: 1,
      returned: [{ tenantId, subdomain, status: 'closed' }],
      uncertified: [tenantId],
    });
    expect(await named([tenantId])).toEqual([tenantId]);
    expect(await named([newId()])).toEqual([]);
    expect((await quietly(() => runToEnd(op.id, { runner }))).state).toBe('done');
    expect(await named([tenantId])).toEqual([]);
  }, 60_000);

  it('counts in the last certificate and entry what the failed deletions before it removed and kept', async () => {
    const { tenantId } = await newTenant('dlf');
    const objects = createLocalObjectStore(process.env.FILES_DIR as string);
    for (const text of ['one', 'two']) await storeTenantFile(objects, tenantId, text);
    await plantAudit(tenantId, [
      { table: 'audit_log_v2', id: newId(), at: '2025-03-05T10:00:00Z' },
    ]);
    const opsDir = process.env.OPS_DIR as string;
    const away = (value: string) => async (next: string) => {
      if (next === 'platform') vi.stubEnv('OPS_DIR', value);
    };
    const first = await remove(tenantId, { afterPhase: away('/dev/null/none') });
    vi.stubEnv('OPS_DIR', opsDir);
    // No store at all in the last phase: it does not end without the entry either.
    const second = await remove(tenantId, {
      afterPhase: async (next) => {
        if (next === 'platform') vi.stubEnv('APP_ENV', 'production');
      },
    });
    vi.stubEnv('APP_ENV', 'test');
    expect([first.state, second.state, second.row?.error_code]).toEqual([
      'failed',
      'failed',
      'no_store',
    ]);
    // Failed before it removed anything: its files are none of the certificate's.
    vi.stubEnv('APP_ENV', 'production');
    expect((await remove(tenantId)).row?.error_code).toBe('no_store');
    vi.stubEnv('APP_ENV', 'test');
    const last = await remove(tenantId);
    expect(last.state).toBe('done');
    const [certificate] = await platform(
      'select rows, files_removed::int as files, retained from platform.deletion_certificates where tenant_id = $1::uuid',
      [tenantId],
    );
    const kept = (await registered(tenantId)).map((f) => f.object_key).sort();
    const rows = certificate?.rows as Record<string, number>;
    const retained = certificate?.retained as { key: string; rows: number }[];
    expect(certificate?.files).toBe(2);
    expect(rows.file_objects).toBe(2);
    expect(rows.audit_log_v2).toBeGreaterThanOrEqual(1);
    expect(retained.map((f) => f.key).sort()).toEqual(kept);
    expect(kept.some((key) => key.includes(first.id))).toBe(true);
    expect(await entryOf(tenantId, last.id)).toMatchObject({ rows, filesRemoved: 2, retained });
    expect(last.row?.result).toMatchObject({ filesRemoved: 2, retainedFiles: kept.length });
  }, 90_000);

  it('names no file of an earlier deletion that ended before its line', async () => {
    const { tenantId } = await newTenant('dlh');
    await plantAudit(tenantId, [
      { table: 'audit_log_v2', id: newId(), at: '2025-03-05T10:00:00Z' },
    ]);
    // Its audit log is kept and registered; then a restore run stops it before it removes anything.
    const first = await remove(tenantId, {
      afterPhase: async (next) => {
        if (next !== 'objects') return;
        await platform(
          `insert into platform.tenant_restore_runs
             (id, tenant_id, at, dry_run, reason, requested_by, via)
           values ($1, $2, now(), true, 'certificate test', $3, 'api')`,
          [newId(), tenantId, newId()],
        );
      },
    });
    expect([first.state, first.row?.error_code]).toEqual(['failed', 'restore_open']);
    const before = (await registered(tenantId)).map((f) => f.object_key);
    expect(before.some((key) => key.includes(first.id))).toBe(true);
    await platform(
      `update platform.tenant_restore_runs set state = 'cancelled' where tenant_id = $1::uuid`,
      [tenantId],
    );
    const last = await remove(tenantId);
    expect(last.state).toBe('done');
    const [certificate] = await platform(
      'select retained from platform.deletion_certificates where tenant_id = $1::uuid',
      [tenantId],
    );
    const keys = ((certificate?.retained ?? []) as { key: string }[]).map((f) => f.key);
    expect(keys.some((key) => key.includes(last.id))).toBe(true);
    expect(keys.filter((key) => key.includes(first.id))).toEqual([]);
    expect(JSON.stringify(await entryOf(tenantId, last.id))).not.toContain(first.id);
  }, 60_000);

  it('counts a file once when the first deletion failed before its row went', async () => {
    const { tenantId } = await newTenant('dlg');
    const objects = createLocalObjectStore(process.env.FILES_DIR as string);
    await storeTenantFile(objects, tenantId, 'one');
    // Files counted and gone, no table touched: the purge begins without a store for the audit log.
    const first = await remove(tenantId, {
      afterPhase: async (next) => {
        if (next === 'purge') vi.stubEnv('APP_ENV', 'production');
      },
    });
    vi.stubEnv('APP_ENV', 'test');
    expect([first.state, first.row?.error_code]).toEqual(['failed', 'no_store']);
    expect(first.row?.cursor).toMatchObject({ filesRemoved: 1, rows: {} });
    expect((await remove(tenantId)).state).toBe('done');
    const [certificate] = await platform(
      `select rows->'file_objects' as rows, files_removed::int as files
         from platform.deletion_certificates where tenant_id = $1::uuid`,
      [tenantId],
    );
    expect(certificate).toEqual({ rows: 1, files: 1 });
  }, 60_000);

  it('does not name one whose own deletion is still under way or failed, and ends done only with its entry', async () => {
    const { tenantId } = await newTenant('dlc');
    // The store does not take the entry: the deletion does not end without it.
    const opsDir = process.env.OPS_DIR;
    const refused = await remove(tenantId, {
      afterPhase: (next) => {
        if (next === 'platform') vi.stubEnv('OPS_DIR', '/dev/null/none');
      },
    });
    vi.stubEnv('OPS_DIR', opsDir as string);
    expect(refused.state).toBe('failed');
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(1);
    expect((await remove(tenantId)).state).toBe('done');

    const other = await newTenant('dld');
    const op = newId();
    await platform(
      `insert into platform.tenant_operations (id, tenant_id, kind, state)
       values ($1::uuid, $2::uuid, 'delete', 'failed')`,
      [op, other.tenantId],
    );
    await store().putDeletion({ tenantId: other.tenantId, operationId: op }, new Uint8Array([1]));
    expect(await named([other.tenantId])).toEqual([]);
    // The same tenant with a later, finished deletion on the list is named.
    await store().putDeletion(
      { tenantId: other.tenantId, operationId: newId() },
      new Uint8Array([1]),
    );
    expect(await named([other.tenantId])).toEqual([other.tenantId]);
  }, 60_000);

  it('says nothing without a store, and fails rather than say "none" when the list cannot be read', async () => {
    vi.stubEnv('APP_ENV', 'production');
    expect(await DELETION_UNDONE_RULE.evaluate({ now: NOW })).toEqual([]);
    vi.stubEnv('APP_ENV', 'test');
    const broken = {
      listDeletions: () => Promise.reject(new Error('no answer')),
    } as unknown as OpsStore;
    await expect(returnedTenants(broken, authDb('admin'))).rejects.toThrow('no answer');
  });
});

describe('the entries in the store', () => {
  const client = fakeS3();
  const LOCAL = tempDir();
  const both: [string, () => OpsStore, (key: string) => Promise<void>][] = [
    ['local', () => createLocalOpsStore({ dir: LOCAL }), async () => {}],
    [
      's3',
      () =>
        createS3OpsStore({
          bucket: 'erp-ops-test',
          client,
          presign: async () => 'https://x.invalid/',
        }),
      async (key) => {
        client.objects.set(key, Buffer.from('x'));
      },
    ],
  ];
  it.each(both)(
    '%s: written, read and listed; no file key, and no link opens one',
    async (_n, make, plant) => {
      const s = make();
      expect(await s.listDeletions()).toEqual([]);
      const a = { tenantId: newId(), operationId: newId() };
      const b = { tenantId: newId(), operationId: newId() };
      for (const entry of [a, b, a]) await s.putDeletion(entry, new Uint8Array([7]));
      // What is not an entry is left out.
      await plant(`deletions/${a.tenantId}/x.json.gz`);
      const byId = (x: { tenantId: string }, y: { tenantId: string }) =>
        x.tenantId < y.tenantId ? -1 : 1;
      expect((await s.listDeletions()).sort(byId)).toEqual([a, b].sort(byId));
      expect([...((await s.readDeletion(a)) ?? [])]).toEqual([7]);
      expect(await s.readDeletion({ ...a, operationId: newId() })).toBeNull();
      const key = deletionKey(a.tenantId, a.operationId);
      for (const call of [
        () => s.put(key, new Uint8Array([1])),
        () => s.remove(key),
        () => s.read(key),
        () => s.signGet(key, 'x.json'),
      ]) {
        await expect((async () => call())()).rejects.toThrow(TypeError);
      }
      // The exports of a tenant go without its entry.
      await s.removeExports(a.tenantId);
      expect(await s.listDeletions()).toHaveLength(2);
      for (const bad of ['..', `${a.tenantId}/..`, a.tenantId.toUpperCase(), '']) {
        expect(() => deletionKey(bad, a.operationId)).toThrow(TypeError);
        expect(() => deletionKey(a.tenantId, bad)).toThrow(TypeError);
      }
    },
  );
});
