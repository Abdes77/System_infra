// The deletion operation (T11FS05, docs/design/part-11.md 2.10, 2.11, 4.6): the runner of kind
// `delete` in its phases, stopped after every phase (a throw) and inside them (the budget of a
// fake clock) and run again to the end; the audit log of both tables retained once (a twin once),
// the tail row that arrived after the retain phase in its `-tail` file, the files read back equal
// to the rows, registered with the right `expires_at`, kept after `removeTenant`; the certificate
// and the staff audit row; tenant B unchanged; and the refusals: a reopened tenant (`not_closed`),
// an open restore run (`restore_open`), a running export (wait), a running deletion
// (`operation_open`), a queued automatic deletion taken over by staff, the cleanup of an
// unfinished retained file, and the restore guard; a store that goes away and a tenant reopened
// between two slices; the years of the retained files changed while it runs. Small tenants, a handful of tables, pages of 2
// and batches of 3 (the runner's seams); every tenant table is proved in delete-all.slow.test.ts.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fingerprint, rowCounts, tenantTables } from '../../../db/test/lifecycle/support.ts';
import '../../src/index.ts';
import {
  createDeleteRunner,
  type DeletePhase,
  deleteTenant,
  RETAIN_LAG_MS,
} from '../../src/lifecycle/delete.ts';
import {
  createOperation,
  getOperation,
  LIFECYCLE_OPERATION_OPEN,
  LIFECYCLE_RESTORE_GUARD,
} from '../../src/lifecycle/operations.ts';
import { opsStore, retainedKey } from '../../src/lifecycle/ops-store.ts';
import { correctExpiry, registerRetainedFile } from '../../src/lifecycle/retained.ts';
import { openWriter } from '../../src/lifecycle/writer.ts';
import { restoreGuards } from '../../src/restore/replay.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  auditCounts,
  auditLog,
  closedAtOf,
  newTenant,
  operationRow,
  type PlantedAudit,
  plantAudit,
  platformCount,
  quietly,
  registered,
  retainedLines,
  runToEnd,
  setAutoDelete,
  setStatus,
  storeTenantFile,
  stubStores,
  waiterFor,
} from './delete-support.ts';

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

// Undone after the last case, so the file can share its worker with other files.
afterAll(() => {
  vi.unstubAllEnvs();
});

const app = staffApp({ lifecycleTick: false });
let stores: ReturnType<typeof stubStores>;
let owner: StaffTestSession;
/** A: the tenant deleted in phases. B: active, never touched. R: reopened. S: refusals. O: taken over. */
let a: { tenantId: string; subdomain: string };
let b: { tenantId: string; subdomain: string };
let r: { tenantId: string; subdomain: string };
let s: { tenantId: string; subdomain: string };
let o: { tenantId: string; subdomain: string };
const twin = newId();
const planted: PlantedAudit[] = [
  { table: 'audit_log_v2', id: newId(), at: '2025-03-05T10:00:00.123456Z' },
  { table: 'audit_log_v2', id: newId(), at: '2025-03-05T10:00:00.123457Z' },
  { table: 'audit_log_v2', id: newId(), at: '2025-03-20T08:00:00Z' },
  { table: 'audit_log_v2', id: newId(), at: '2025-04-30T23:59:59.999999Z' },
  { table: 'audit_log', id: newId(), at: '2025-03-07T12:00:00Z' },
  { table: 'audit_log', id: newId(), at: '2025-01-15T00:00:00Z' },
  // One row copied by the switch: in both tables, retained once.
  { table: 'audit_log', id: twin, at: '2025-02-01T00:00:00Z' },
  { table: 'audit_log_v2', id: twin, at: '2025-02-01T00:00:00Z' },
];

const storeFile = (tenantId: string, text: string) =>
  storeTenantFile(stores.objects, tenantId, text);

const del = (tenantId: string, subdomain: string) =>
  app.call('tenants.delete', { tenantId, confirmSubdomain: subdomain }, owner.cookie);

beforeAll(async () => {
  stores = stubStores();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  owner = await signInStaff('owner');
  [a, b, r, s, o] = await Promise.all([
    newTenant('dla'),
    newTenant('dlb', 'active'),
    newTenant('dlr', 'active'),
    newTenant('dls'),
    newTenant('dlo'),
  ]);
  await plantAudit(a.tenantId, planted);
  await plantAudit(b.tenantId, [
    { table: 'audit_log_v2', id: newId(), at: '2025-03-05T10:00:00Z' },
  ]);
  await storeFile(a.tenantId, 'bytes of A');
  await storeFile(b.tenantId, 'bytes of B');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_retention (tenant_id, audit_keep_years, reason, updated_by)
       values ($1, 8, 'asked by the tenant', $2)`,
      [a.tenantId, owner.staffId],
    ),
  );
}, 30_000);

describe('the deletion operation', () => {
  it('stops after every phase and inside them, then deletes A with its audit log retained once, a certificate, and B unchanged', async () => {
    const tables = await tenantTables('tenant');
    const bBefore = await fingerprint('tenant', b.tenantId, tables);
    const counts = await auditCounts(a.tenantId);
    expect(counts.audit_log).toBeGreaterThanOrEqual(3);
    expect(counts.audit_log_v2).toBeGreaterThanOrEqual(5);
    let expected = new Map<string, unknown>();
    const late = newId();
    const stops: DeletePhase[] = [];
    const runner = createDeleteRunner({
      pageSize: 2,
      batchSize: 3,
      onlyTables: ['file_objects'],
      async afterPhase(next) {
        if (stops.includes(next) || next === 'check') return;
        stops.push(next);
        if (next === 'objects') {
          // After the retain phase: a late job's audit row. The tail must keep it.
          await plantAudit(a.tenantId, [
            { table: 'audit_log_v2', id: late, at: new Date().toISOString() },
          ]);
          expected = await auditLog(a.tenantId);
        }
        throw new Error(`test stop before ${next}`);
      },
    });
    const op = await createOperation(a.tenantId, 'delete');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { state, runs } = await runToEnd(op.id, { runner, budgetMs: 10_000, step: 300 });
    vi.mocked(console.error).mockRestore();
    expect(state).toBe('done');
    expect(stops).toEqual(['retain', 'documents', 'objects', 'purge', 'platform']);
    // Five throws and at least one budget stop.
    expect(runs).toBeGreaterThan(6);
    expect(expected.has(late)).toBe(true);
    expect(expected.has(twin)).toBe(true);

    // Every audit row kept exactly once, equal to the row, the late one in a tail file.
    const files = await registered(a.tenantId);
    const seen = new Map<string, unknown>();
    for (const f of files) {
      expect(f.kind).toBe('audit');
      expect(f.source).toBe('deletion');
      expect(f.object_key).toMatch(
        new RegExp(
          `^retained/${a.tenantId}/audit/\\d{4}-\\d{2}-deletion-${op.id}(-tail)?\\.jsonl\\.gz$`,
        ),
      );
      const lines = await retainedLines(f.object_key);
      expect(Number(f.rows), f.object_key).toBe(lines.length);
      const bytes = (await opsStore()?.read(f.object_key)) as Uint8Array;
      expect(Number(f.bytes)).toBe(bytes.byteLength);
      expect(f.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
      for (const line of lines) {
        const id = String(line.id);
        expect(seen.has(id), `row ${id} kept twice`).toBe(false);
        seen.set(id, line);
        expect(String(line.at).slice(0, 7), f.object_key).toBe(f.period_from.slice(0, 7));
      }
      // The end of the month plus the tenant's 8 years.
      const end = new Date(f.period_to);
      end.setUTCFullYear(end.getUTCFullYear() + 8);
      expect(f.expires_at).toBe(end.toISOString().replace('.000Z', 'Z'));
    }
    expect(seen).toEqual(expected);
    // Both tables, the twin once.
    expect(seen.size).toBe(counts.audit_log + counts.audit_log_v2 + 1 - 1);
    const tail = files.find((f) => f.object_key.endsWith('-tail.jsonl.gz'));
    expect(tail).toBeDefined();
    expect((await retainedLines(tail?.object_key ?? '')).map((l) => l.id)).toContain(late);
    expect(files.map((f) => f.period_from.slice(0, 7))).toEqual(
      expect.arrayContaining(['2025-01', '2025-02', '2025-03', '2025-04']),
    );

    // The certificate: what went and what was kept.
    const [cert] = await withConn('migrator', 'platform', (c) =>
      c.query<{
        operation_id: string;
        name: string;
        subdomain: string;
        closed_at: Date | null;
        rows: Record<string, number>;
        files_removed: string;
        retained: { key: string; rows: number; bytes: number; sha256: string }[];
        stripe: Record<string, unknown>;
      }>('select * from platform.deletion_certificates where tenant_id = $1::uuid', [a.tenantId]),
    );
    expect(cert?.operation_id).toBe(op.id);
    expect(cert?.subdomain).toBe(a.subdomain);
    expect(cert?.closed_at).not.toBeNull();
    expect(cert?.rows).toEqual({
      file_objects: 1,
      audit_log: counts.audit_log,
      audit_log_v2: counts.audit_log_v2 + 1,
    });
    expect(Number(cert?.files_removed)).toBe(1);
    expect([...(cert?.retained ?? [])].sort((x, y) => (x.key < y.key ? -1 : 1))).toEqual(
      files
        .map((f) => ({
          key: f.object_key,
          rows: Number(f.rows),
          bytes: Number(f.bytes),
          sha256: f.sha256,
        }))
        .sort((x, y) => (x.key < y.key ? -1 : 1)),
    );
    expect(cert?.stripe).toEqual({ customerId: null, subscriptionIds: [] });

    // One staff audit row, of nobody (an automatic deletion), with counts and no record value.
    const audit = await withConn('migrator', 'platform', (c) =>
      c.query<{ staff_id: string | null; detail: Record<string, unknown> }>(
        `select staff_id, detail from platform.staff_audit
          where action = 'lifecycle.delete' and target = $1`,
        [`tenant:${a.tenantId}`],
      ),
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.staff_id).toBeNull();
    expect(audit[0]?.detail).toMatchObject({ operationId: op.id, retainedRows: expected.size });
    expect(JSON.stringify(audit[0]?.detail)).not.toContain('planted');

    const done = await operationRow(op.id);
    expect(done?.state).toBe('done');
    expect(done?.result).toMatchObject({ retainedRows: expected.size, filesRemoved: 1 });

    // Nothing of A is left; its retained files survived the removal of its objects.
    expect(await platformCount('platform.tenants where id = $1::uuid', a.tenantId)).toBe(0);
    const left = await rowCounts(
      'tenant',
      a.tenantId,
      tables.map((t) => t.name),
    );
    expect(Object.entries(left).filter(([, n]) => n !== 0)).toEqual([]);
    expect(existsSync(join(stores.objectsDir, 't', a.tenantId))).toBe(false);
    expect(existsSync(join(stores.opsDir, 'retained', a.tenantId, 'audit'))).toBe(true);

    // B: every row as it was (key, xmin, content), its file and its tenant row.
    expect(await fingerprint('tenant', b.tenantId, tables)).toEqual(bBefore);
    expect(await platformCount('platform.tenants where id = $1::uuid', b.tenantId)).toBe(1);
    expect(await registered(b.tenantId)).toEqual([]);

    // A later deletion of the deleted tenant finds its certificate and ends done.
    const again = await createOperation(a.tenantId, 'delete');
    expect((await runToEnd(again.id, { runner })).state).toBe('done');
    expect((await operationRow(again.id))?.result).toMatchObject({ retainedRows: expected.size });
  }, 30_000);

  it('ends when no slice has room for all the empty tables: each goes on where the last one stopped', async () => {
    const e = await newTenant('dle');
    const tables = (await tenantTables('tenant')).slice(0, 40).map((t) => t.name);
    const op = await createOperation(e.tenantId, 'delete');
    // 10 s of a fake clock moved 400 ms at each look: about 20 tables per slice.
    const { state, runs } = await runToEnd(op.id, {
      runner: createDeleteRunner({ onlyTables: tables }),
      budgetMs: 10_000,
      step: 400,
      maxRuns: 12,
    });
    expect(state).toBe('done');
    expect(runs).toBeGreaterThan(1);
    expect(await platformCount('platform.tenants where id = $1::uuid', e.tenantId)).toBe(0);
  });

  it('ends a deletion of a reopened tenant as cancelled, not_closed, and keeps it', async () => {
    // Closed when the deletion was asked for, open again when it starts.
    await setStatus(r.tenantId, 'closed');
    const op = await createOperation(r.tenantId, 'delete');
    await setStatus(r.tenantId, 'active');
    const { state } = await runToEnd(op.id, { runner: createDeleteRunner() });
    expect(state).toBe('cancelled');
    expect((await operationRow(op.id))?.error_code).toBe('not_closed');
    expect(await platformCount('platform.tenants where id = $1::uuid', r.tenantId)).toBe(1);
    expect(await registered(r.tenantId)).toEqual([]);
    // The procedure refuses an active tenant before any operation.
    const res = await del(r.tenantId, r.subdomain);
    expect(res.status).toBe(422);
    expect(res.data).toMatchObject({ data: { issues: [{ code: 'not_closed' }] } });
  });

  it('fails with other_region for a tenant another region serves, before anything is written (TS7B-F4)', async () => {
    const far = await newTenant('dlf');
    const file = await storeFile(far.tenantId, 'bytes in another region');
    // `ca` has no deployment of its own: the one of `na` serves it.
    for (const region of ['na', 'ca']) {
      await withConn('migrator', 'platform', (c) =>
        c.query('update platform.tenants set region = $2 where id = $1::uuid', [
          far.tenantId,
          region,
        ]),
      );
      const op = await createOperation(far.tenantId, 'delete');
      expect((await runToEnd(op.id, { runner: createDeleteRunner() })).state).toBe('failed');
      expect((await operationRow(op.id))?.error_code).toBe('other_region');
      expect(await registered(far.tenantId)).toEqual([]);
      expect(await stores.objects.read({ tenantId: far.tenantId, fileId: file })).not.toBeNull();
      expect(await platformCount('platform.tenants where id = $1::uuid', far.tenantId)).toBe(1);
    }
  });

  it('fails with restore_open while a restore run is open, and the procedure refuses', async () => {
    const run = newId();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_restore_runs
           (id, tenant_id, at, dry_run, reason, requested_by, via)
         values ($1, $2, now(), true, 'restore check', $3, 'api')`,
        [run, s.tenantId, owner.staffId],
      ),
    );
    try {
      const op = await createOperation(s.tenantId, 'delete');
      expect((await runToEnd(op.id, { runner: createDeleteRunner() })).state).toBe('failed');
      expect((await operationRow(op.id))?.error_code).toBe('restore_open');
      const res = await del(s.tenantId, s.subdomain);
      expect(res.status).toBe(409);
      expect(res.data).toMatchObject({ data: { reason: 'restore_open' } });
      expect(await platformCount('platform.tenants where id = $1::uuid', s.tenantId)).toBe(1);
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query(`update platform.tenant_restore_runs set state = 'cancelled' where id = $1`, [run]),
      );
    }
  });

  it('deletes the tenant’s moves between databases with it, and no other tenant’s (TS6DS01b)', async () => {
    const gone = await newTenant('dlm');
    const database = `dl${newId().replaceAll('-', '').slice(-16)}`;
    const moves = (tenantId: string) =>
      platformCount('platform.tenant_moves where tenant_id = $1::uuid', tenantId);
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `insert into platform.databases (id, region, state, accepts_new)
         values ($1, 'eu', 'retired', false)`,
        [database],
      );
      for (const [tenantId, state] of [
        [gone.tenantId, 'done'],
        [gone.tenantId, 'scheduled'],
        [b.tenantId, 'done'],
      ]) {
        await c.query(
          `insert into platform.tenant_moves
             (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
           values ($1, $2, 'main', $3, $4, now() + interval '30 days', 'deletion check')`,
          [newId(), tenantId, database, state],
        );
      }
    });
    try {
      expect(await moves(gone.tenantId)).toBe(2);
      await deleteTenant(gone.tenantId, undefined, { cancelSubscriptions: false });
      expect(await moves(gone.tenantId)).toBe(0);
      expect(await platformCount('platform.tenants where id = $1::uuid', gone.tenantId)).toBe(0);
      expect(await moves(b.tenantId)).toBe(1);
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        await c.query('delete from platform.tenant_moves where to_database_id = $1', [database]);
        await c.query('delete from platform.databases where id = $1', [database]);
      });
    }
  });

  describe('beside a move of the tenant to another database (TS6DS11b)', () => {
    const database = `dl${newId().replaceAll('-', '').slice(-16)}`;
    const onPlatform = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query<T>(text, params));
    beforeAll(() =>
      onPlatform(
        `insert into platform.databases (id, region, state, accepts_new)
         values ($1, 'eu', 'retired', false)`,
        [database],
      ),
    );
    afterAll(async () => {
      await onPlatform('delete from platform.tenant_moves where to_database_id = $1', [database]);
      await onPlatform('delete from platform.databases where id = $1', [database]);
    });
    /** A row of a move that would be cleaned in a week. */
    const openMove = async (tenantId: string, state: string): Promise<string> => {
      const id = newId();
      await onPlatform(
        `insert into platform.tenant_moves
           (id, tenant_id, from_database_id, to_database_id, state, window_at, cleanup_after,
            reason, error)
         values ($1, $2, 'main', $3, $4, now() + interval '3 days', now() + interval '7 days',
                 'deletion check', 'a_code')`,
        [id, tenantId, database, state],
      );
      return id;
    };
    const moveRow = async (id: string) =>
      (
        await onPlatform<{ state: string; asked: boolean; due: boolean; error: string | null }>(
          `select state, cursor ? 'abort_requested' as asked, cleanup_after <= now() as due, error
             from platform.tenant_moves where id = $1::uuid`,
          [id],
        )
      )[0];
    const untouched = (state: string) => ({ state, asked: false, due: false, error: 'a_code' });
    const setMove = (id: string, state: string) =>
      onPlatform('update platform.tenant_moves set state = $2 where id = $1::uuid', [id, state]);
    const deletions = (tenantId: string) =>
      platformCount('platform.tenant_operations where tenant_id = $1::uuid', tenantId);
    const runner = createDeleteRunner({ onlyTables: ['file_objects'], cancelSubscriptions: false });
    /** The deletion until it ends or waits; each look is past the hour that the one before set. */
    let looks = 0;
    const look = (id: string) => {
      looks += 1;
      return runToEnd(id, { runner, base: new Date(Date.now() + looks * 2 * 3_600_000) });
    };

    it.each(['scheduled', 'copying', 'ready', 'read_only', 'verifying', 'switching'])(
      'staff are refused with move_open while it is %s, and nothing is written',
      async (state) => {
        const t = await newTenant('dlv');
        const id = await openMove(t.tenantId, state);
        const res = await del(t.tenantId, t.subdomain);
        expect(res.status, JSON.stringify(res.data)).toBe(409);
        expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'move_open' } });
        expect(await deletions(t.tenantId)).toBe(0);
        expect(await moveRow(id)).toEqual(untouched(state));
      },
    );

    it.each(['switched', 'cleaning'])(
      'staff may ask while it is %s: the deletion waits for the old copy to go',
      async (state) => {
        const t = await newTenant('dlw');
        const id = await openMove(t.tenantId, state);
        const res = await del(t.tenantId, t.subdomain);
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        const { deleted, operationId } = res.data as { deleted: boolean; operationId: string };
        expect(deleted).toBe(false);
        expect(await operationRow(operationId)).toMatchObject({
          state: 'queued',
          progress: { phase: 'check', waiting: 'move_open' },
        });
        expect(await moveRow(id)).toEqual({ ...untouched(state), due: state === 'switched' });
        await setMove(id, 'done');
        expect((await look(operationId)).state).toBe('done');
        expect(await platformCount('platform.tenants where id = $1::uuid', t.tenantId)).toBe(0);
      },
    );

    it.each(['copying', 'ready', 'read_only', 'verifying'])(
      'the check of a waiting deletion asks one that is %s to be given up, once, and waits',
      async (state) => {
        const t = await newTenant('dlx');
        const id = await openMove(t.tenantId, state);
        const op = await createOperation(t.tenantId, 'delete');
        for (const _ of ['asked', 'asked again']) {
          expect((await look(op.id)).state).toBe('queued');
          expect(await moveRow(id)).toEqual({ ...untouched(state), asked: true });
        }
        expect((await operationRow(op.id))?.progress).toMatchObject({ waiting: 'move_open' });
        await setMove(id, 'aborted');
        expect((await look(op.id)).state).toBe('done');
      },
    );

    it('one that is scheduled ends at once, and the deletion goes on; one that switches is let be', async () => {
      const t = await newTenant('dly');
      await openMove(t.tenantId, 'scheduled');
      const op = await createOperation(t.tenantId, 'delete');
      expect((await look(op.id)).state).toBe('done');

      const u = await newTenant('dlz');
      const id = await openMove(u.tenantId, 'switching');
      const other = await createOperation(u.tenantId, 'delete');
      expect((await look(other.id)).state).toBe('queued');
      expect(await moveRow(id)).toEqual(untouched('switching'));
      // The next look finds it switched.
      await setMove(id, 'switched');
      expect((await look(other.id)).state).toBe('queued');
      expect(await moveRow(id)).toEqual({ ...untouched('switched'), due: true });
    });

    it('a tenant opened again while it waits: cancelled, and nothing more than the end of the move', async () => {
      const t = await newTenant('dlu');
      await storeFile(t.tenantId, 'bytes of U');
      const id = await openMove(t.tenantId, 'copying');
      const op = await createOperation(t.tenantId, 'delete');
      expect((await look(op.id)).state).toBe('queued');
      await setStatus(t.tenantId, 'active');
      expect((await look(op.id)).state).toBe('cancelled');
      expect((await operationRow(op.id))?.error_code).toBe('not_closed');
      expect(await moveRow(id)).toEqual({ ...untouched('copying'), asked: true });
      expect((await rowCounts('tenant', t.tenantId, ['file_objects'])).file_objects).toBe(1);
      expect(existsSync(join(stores.objectsDir, 't', t.tenantId))).toBe(true);
      expect(await registered(t.tenantId)).toEqual([]);
    });

    it.each(['no_store', 'restore_open', 'not_closed'])(
      'one that ends %s has asked for nothing',
      async (code) => {
        const t = await newTenant('dlk');
        const moves = [];
        for (const state of ['scheduled', 'switched']) {
          const id = await openMove(t.tenantId, state);
          const op = await createOperation(t.tenantId, 'delete');
          if (code === 'no_store') vi.stubEnv('NODE_ENV', 'production');
          if (code === 'not_closed') await setStatus(t.tenantId, 'active');
          if (code === 'restore_open') {
            await onPlatform(
              `insert into platform.tenant_restore_runs
                 (id, tenant_id, at, dry_run, reason, requested_by, via)
               values ($1, $2, now(), true, 'restore check', $3, 'api')
               on conflict do nothing`,
              [newId(), t.tenantId, owner.staffId],
            );
          }
          try {
            await look(op.id);
          } finally {
            vi.stubEnv('NODE_ENV', 'test');
          }
          expect((await operationRow(op.id))?.error_code).toBe(code);
          moves.push(await moveRow(id));
          await setMove(id, 'done');
          await setStatus(t.tenantId, 'closed');
        }
        expect(moves).toEqual([untouched('scheduled'), untouched('switched')]);
      },
    );

    it('a tenant opened again right before the move is asked: its move is let be', async () => {
      const t = await newTenant('dlj');
      const id = await openMove(t.tenantId, 'scheduled');
      const op = await createOperation(t.tenantId, 'delete');
      let run: ReturnType<typeof look> | undefined;
      await withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
        await c.query(
          `update platform.tenants set status = 'active', closed_at = null where id = $1::uuid`,
          [t.tenantId],
        );
        // It has seen the tenant closed, and waits for its row.
        run = look(op.id);
        await waiterFor(me?.pid as number);
        await c.query('commit');
      });
      expect((await run)?.state).toBe('cancelled');
      expect((await operationRow(op.id))?.error_code).toBe('not_closed');
      expect(await moveRow(id)).toEqual(untouched('scheduled'));
    });
  });

  it('waits a minute while an export of the tenant runs, and the restore guard refuses meanwhile', async () => {
    expect(restoreGuards().map(([name]) => name)).toContain(LIFECYCLE_RESTORE_GUARD);
    const guard = restoreGuards().find(([name]) => name === LIFECYCLE_RESTORE_GUARD)?.[1];
    const ctx = { tenantId: s.tenantId, livePlatform: authDb('admin') };
    const check = () => guard?.(ctx as never);
    expect(await check()).toBeNull();

    const exp = await createOperation(s.tenantId, 'export', {
      notBefore: new Date(Date.now() + 86_400_000),
    });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_operations
            set state = 'running', lease_until = now() + interval '1 day' where id = $1`,
        [exp.id],
      ),
    );
    const op = await createOperation(s.tenantId, 'delete');
    try {
      expect(await check()).toBe(LIFECYCLE_OPERATION_OPEN);
      const { state } = await runToEnd(op.id, { runner: createDeleteRunner() });
      expect(state).toBe('queued');
      const row = await operationRow(op.id);
      // Nothing was done yet; only the closing it was found under is kept.
      expect(row?.cursor).toMatchObject({
        phase: 'check',
        tenant: null,
        retained: [],
        filesRemoved: null,
        removalStartedAt: null,
        closing: { at: await closedAtOf(s.tenantId), by: null },
      });
      // One minute after the run's time (61 s after the start of runToEnd's time line).
      expect(row?.not_before.getTime()).toBeGreaterThan(Date.now() + 100_000);
      expect(row?.not_before.getTime()).toBeLessThan(Date.now() + 125_000);
      expect(await platformCount('platform.tenants where id = $1::uuid', s.tenantId)).toBe(1);
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.tenant_operations set state = 'cancelled', lease_until = null
            where id = any($1::uuid[])`,
          [[exp.id, op.id]],
        ),
      );
    }
    expect(await check()).toBeNull();
  });

  it('answers operation_open while a deletion of the tenant runs', async () => {
    const op = await createOperation(s.tenantId, 'delete', {
      notBefore: new Date(Date.now() + 86_400_000),
    });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_operations
            set state = 'running', lease_until = now() + interval '1 day' where id = $1`,
        [op.id],
      ),
    );
    try {
      const res = await del(s.tenantId, s.subdomain);
      expect(res.status).toBe(409);
      expect(res.data).toMatchObject({ data: { reason: 'operation_open' } });
      expect(await platformCount('platform.tenants where id = $1::uuid', s.tenantId)).toBe(1);
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.tenant_operations set state = 'failed', lease_until = null
            where id = $1`,
          [op.id],
        ),
      );
    }
  });

  it('fails with no_store before anything is removed when production has no ops store', async () => {
    const op = await createOperation(s.tenantId, 'delete');
    vi.stubEnv('NODE_ENV', 'production');
    try {
      expect((await runToEnd(op.id, { runner: createDeleteRunner() })).state).toBe('failed');
    } finally {
      vi.stubEnv('NODE_ENV', 'test');
    }
    expect((await operationRow(op.id))?.error_code).toBe('no_store');
    expect(await platformCount('platform.tenants where id = $1::uuid', s.tenantId)).toBe(1);
    expect(await registered(s.tenantId)).toEqual([]);
  });

  /** A runner that stops (a throw) the first time `at` comes next, after running `then`. */
  const stoppingAt = (at: DeletePhase, then: () => Promise<void>) => {
    let stopped = false;
    return createDeleteRunner({
      onlyTables: ['file_objects'],
      async afterPhase(next) {
        if (next !== at || stopped) return;
        stopped = true;
        await then();
        throw new Error(`test stop before ${next}`);
      },
    });
  };
  const fileRowCount = async (tenantId: string) =>
    (await rowCounts('tenant', tenantId, ['file_objects'])).file_objects;

  it.each(['objects', 'purge'] as const)(
    'removes no object and no row when the ops store is gone at phase %s',
    async (phase) => {
      const t = await newTenant('dln');
      await storeFile(t.tenantId, 'bytes of N');
      const op = await createOperation(t.tenantId, 'delete');
      const runner = stoppingAt(phase, async () => {
        vi.stubEnv('NODE_ENV', 'production');
      });
      const rowsBefore = await auditCounts(t.tenantId);
      try {
        expect((await quietly(() => runToEnd(op.id, { runner }))).state).toBe('failed');
      } finally {
        vi.stubEnv('NODE_ENV', 'test');
      }
      expect((await operationRow(op.id))?.error_code).toBe('no_store');
      expect(await fileRowCount(t.tenantId)).toBe(1);
      expect(await auditCounts(t.tenantId)).toEqual(rowsBefore);
      // The objects go in phase `objects`, the rows in `purge`.
      expect(existsSync(join(stores.objectsDir, 't', t.tenantId))).toBe(phase === 'objects');
    },
  );

  it.each(['retain', 'objects'] as const)(
    'stops as not_closed when the tenant is reopened before phase %s, its files and rows kept',
    async (phase) => {
      const t = await newTenant('dlq');
      await storeFile(t.tenantId, 'bytes of Q');
      const op = await createOperation(t.tenantId, 'delete');
      const runner = stoppingAt(phase, () => setStatus(t.tenantId, 'active'));
      const { state, runs } = await quietly(() => runToEnd(op.id, { runner }));
      expect(state).toBe('cancelled');
      expect(runs).toBe(2);
      expect((await operationRow(op.id))?.error_code).toBe('not_closed');
      expect(await platformCount('platform.tenants where id = $1::uuid', t.tenantId)).toBe(1);
      expect(await fileRowCount(t.tenantId)).toBe(1);
      expect(existsSync(join(stores.objectsDir, 't', t.tenantId))).toBe(true);
    },
  );

  it('stops an automatic deletion whose tenant was reopened and closed again meanwhile', async () => {
    const t = await newTenant('dlv');
    await storeFile(t.tenantId, 'bytes of V');
    // Its day is over, so that only the new closing can stop it.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenants set closed_at = now() - interval '40 days' where id = $1::uuid`,
        [t.tenantId],
      ),
    );
    const op = await createOperation(t.tenantId, 'delete', { reason: 'automatic' });
    await setAutoDelete(t.tenantId);
    // Its notice went out more than 7 days ago (planted).
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_operations
            set notice_sent_at = now() - interval '8 days' where id = $1::uuid`,
        [op.id],
      ),
    );
    const runner = stoppingAt('objects', async () => {
      await setStatus(t.tenantId, 'active');
      await setStatus(t.tenantId, 'closed');
    });
    expect((await quietly(() => runToEnd(op.id, { runner }))).state).toBe('cancelled');
    expect((await operationRow(op.id))?.error_code).toBe('not_closed');
    expect(existsSync(join(stores.objectsDir, 't', t.tenantId))).toBe(true);
  });

  it('keeps each file for the years staff set while the deletion ran', async () => {
    const t = await newTenant('dly');
    await plantAudit(t.tenantId, [
      { table: 'audit_log_v2', id: newId(), at: '2025-03-05T10:00:00Z' },
      { table: 'audit_log_v2', id: newId(), at: '2025-04-05T10:00:00Z' },
    ]);
    const op = await createOperation(t.tenantId, 'delete');
    // After `check` fixed the years (7): the staff procedure finds no file of the deletion yet.
    const runner = stoppingAt('retain', async () => {
      const res = await app.call(
        'lifecycle.setRetention',
        { tenantId: t.tenantId, auditKeepYears: 12, reason: 'asked by the tenant' },
        owner.cookie,
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    });
    expect((await quietly(() => runToEnd(op.id, { runner }))).state).toBe('done');
    const files = await registered(t.tenantId);
    // The two months and the tail with the rows of now.
    expect(files.length).toBeGreaterThanOrEqual(2);
    expect(files.slice(0, 2).map((f) => f.expires_at)).toEqual([
      '2037-04-01T00:00:00Z',
      '2037-05-01T00:00:00Z',
    ]);
    for (const f of files) {
      const end = new Date(f.period_to);
      end.setUTCFullYear(end.getUTCFullYear() + 12);
      expect(f.expires_at).toBe(end.toISOString().replace('.000Z', 'Z'));
    }
  });

  it('waits for a change of the years that is in progress before it corrects a file', async () => {
    const t = await newTenant('dlw');
    const file = await registerRetainedFile(
      t.tenantId,
      {
        key: retainedKey(t.tenantId, 'audit', `2025-03-deletion-${newId()}`),
        kind: 'audit',
        source: 'deletion',
        periodFrom: '2025-03-01T00:00:00.000Z',
        periodTo: '2025-04-01T00:00:00.000Z',
        expiresAt: '2032-04-01T00:00:00.000Z',
        rows: 1,
        after: null,
        writer: null,
      },
      { bytes: 1, sha256: 'a'.repeat(64) },
    );
    expect(file.expiresAt).toBe('2032-04-01T00:00:00.000Z');
    // As `lifecycle.setRetention`: the tenant's row locked, the years changed, its files moved
    // (this one was registered after that statement), not committed yet.
    let waited = false;
    let corrected: Promise<void> = Promise.resolve();
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select 1 from platform.tenants where id = $1::uuid for update', [t.tenantId]);
      await c.query(
        `insert into platform.tenant_retention (tenant_id, audit_keep_years, reason, updated_by)
         values ($1, 12, 'asked by the tenant', $2)`,
        [t.tenantId, owner.staffId],
      );
      let ended = false;
      corrected = correctExpiry(t.tenantId, file).then(() => {
        ended = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      waited = !ended;
      await c.query('commit');
    });
    await corrected;
    expect(waited).toBe(true);
    expect((await registered(t.tenantId)).map((f) => f.expires_at)).toEqual([
      '2037-04-01T00:00:00Z',
    ]);
  });

  it('runs a paused deletion that staff took over to its end, its mark kept in the progress', async () => {
    const t = await newTenant('dlz');
    const op = await createOperation(t.tenantId, 'delete', {
      reason: 'automatic',
      requestedBy: owner.staffId,
    });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_operations set progress = '{"paused":"switched_off"}'::jsonb
          where id = $1::uuid`,
        [op.id],
      ),
    );
    const seen: unknown[] = [];
    // Stopped once, so the mark also comes back from the row of a second claim.
    const runner = stoppingAt('objects', async () => {
      seen.push((await operationRow(op.id))?.progress);
    });
    expect((await quietly(() => runToEnd(op.id, { runner }))).state).toBe('done');
    expect(seen).toMatchObject([{ phase: 'objects', paused: 'switched_off' }]);
    expect((await operationRow(op.id))?.progress).toMatchObject({
      phase: 'done',
      paused: 'switched_off',
    });
  });

  it('takes over a paused deletion when staff delete, its key still off, and runs it', async () => {
    const t = await newTenant('dlp');
    const auto = await createOperation(t.tenantId, 'delete', {
      reason: 'automatic',
      notBefore: new Date(Date.now() + 7 * 86_400_000),
    });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_operations set progress = '{"paused":"switched_off"}'::jsonb
          where id = $1::uuid`,
        [auto.id],
      ),
    );
    const res = await del(t.tenantId, t.subdomain);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const answer = res.data as { deleted: boolean; operationId: string };
    expect(answer.operationId).toBe(auto.id);
    if (!answer.deleted) {
      expect((await runToEnd(auto.id, { runner: createDeleteRunner() })).state).toBe('done');
    }
    expect(await operationRow(auto.id)).toMatchObject({
      state: 'done',
      requested_by: owner.staffId,
    });
    expect(await platformCount('platform.tenants where id = $1::uuid', t.tenantId)).toBe(0);
  });

  it('takes over a queued automatic deletion when staff delete, and runs it in the request', async () => {
    const auto = await createOperation(o.tenantId, 'delete', {
      notBefore: new Date(Date.now() + 7 * 86_400_000),
    });
    expect(auto.requestedBy).toBeNull();
    const res = await del(o.tenantId, o.subdomain);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const answer = res.data as { deleted: boolean; operationId: string };
    expect(answer.operationId).toBe(auto.id);
    if (!answer.deleted) {
      expect((await runToEnd(auto.id, { runner: createDeleteRunner() })).state).toBe('done');
    }
    const row = await operationRow(auto.id);
    expect(row?.state).toBe('done');
    expect(row?.requested_by).toBe(owner.staffId);
    expect(await platformCount('platform.tenants where id = $1::uuid', o.tenantId)).toBe(0);
    expect(
      await platformCount('platform.deletion_certificates where tenant_id = $1::uuid', o.tenantId),
    ).toBe(1);
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ action: string; staff_id: string; detail: Record<string, unknown> }>(
        `select action, staff_id, detail from platform.staff_audit
          where target = $1 and action in ('tenants.delete', 'lifecycle.delete') order by action`,
        [`tenant:${o.tenantId}`],
      ),
    );
    expect(rows.map((x) => [x.action, x.staff_id])).toEqual([
      ['lifecycle.delete', owner.staffId],
      ['tenants.delete', owner.staffId],
    ]);
    expect(rows[1]?.detail).toMatchObject({ operationId: auto.id });
    // A second call finds no tenant.
    expect((await del(o.tenantId, o.subdomain)).status).toBe(404);
  });

  it('cleans up after a stop: aborts an unfinished retained file, registers a finished one', async () => {
    // A deletion is only made for a closed tenant.
    await setStatus(r.tenantId, 'closed');
    const store = opsStore();
    if (!store) throw new Error('no ops store');
    const op = await createOperation(r.tenantId, 'delete', {
      notBefore: new Date(Date.now() + 86_400_000),
    });
    const file = (name: string) => ({
      key: retainedKey(r.tenantId, 'audit', `${name}-deletion-${op.id}`),
      kind: 'audit',
      source: 'deletion' as const,
      periodFrom: '2025-05-01T00:00:00.000Z',
      periodTo: '2025-06-01T00:00:00.000Z',
      expiresAt: '2032-06-01T00:00:00.000Z',
      rows: 1,
      after: { at: '2025-05-02T00:00:00.000000Z', id: newId() },
    });
    const open = file('2025-05');
    const openWriterOf = await openWriter(store, open.key);
    await openWriterOf.append(Buffer.from('{"id":"x"}\n'));
    const openCursor = await openWriterOf.checkpoint();
    const finished = {
      ...file('2025-05'),
      key: retainedKey(r.tenantId, 'audit', `2025-05-deletion-${op.id}-tail`),
    };
    const finishedWriter = await openWriter(store, finished.key);
    await finishedWriter.append(Buffer.from('{"id":"y"}\n'));
    const finishedCursor = await finishedWriter.checkpoint();
    await finishedWriter.finish();
    const cursor = {
      phase: 'purge',
      retain: { source: 0, after: null, file: { ...open, writer: openCursor } },
      purge: {
        tables: [],
        index: 0,
        tailDone: false,
        tail: { source: 0, after: null, file: { ...finished, writer: finishedCursor } },
      },
    };
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_operations set state = 'cancelled', cursor = $2::text::jsonb
          where id = $1`,
        [op.id, JSON.stringify(cursor)],
      ),
    );
    const pending = join(stores.opsDir, `${open.key}.pending`);
    expect(existsSync(pending)).toBe(true);
    // Years staff set after the file was begun: the clean-up registers it for those.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_retention (tenant_id, audit_keep_years, reason, updated_by)
         values ($1, 9, 'asked by the tenant', $2)`,
        [r.tenantId, owner.staffId],
      ),
    );
    const ended = await getOperation(op.id);
    if (!ended) throw new Error('no operation');
    const runner = createDeleteRunner();
    await runner.cleanup(ended);
    await runner.cleanup(ended);
    expect(existsSync(pending)).toBe(false);
    expect(await store.stat(open.key)).toBeNull();
    const kept = await registered(r.tenantId);
    expect(kept.map((f) => [f.object_key, Number(f.rows)])).toEqual([[finished.key, 1]]);
    expect(kept[0]?.expires_at).toBe('2034-06-01T00:00:00Z');
    expect(RETAIN_LAG_MS).toBe(60_000);
  });
});
