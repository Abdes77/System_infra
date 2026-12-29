// The independent review of track TRST1 (TRST1S12, design part 38 section 5, item "Audit"): a run
// that `requestRun` ends `failed` `internal` at once, because the tenant's
// `tenant.restore.requested` entry could not be written, still leaves its end in both logs, as
// every failed run does (design 4.4): the tenant's `tenant.restore.failed` entry (when the tenant's
// database takes it) and the staff row `tenantRestore.finished` of the requester. Before the fix
// the run row was the only trace. The request's change is made to fail with an event without a
// topic (`commitChange` refuses it inside the change, so nothing of it is written); no snapshot is
// needed, since the request reads only the source's window.
import { getTenantDb, TenantMovingError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requestRun } from '../../src/restore/engine.ts';
import { type RestoreSource, RestoreSourceError } from '../../src/restore/source.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';

const HOOK_MS = 60_000;
const REASON = 'request audit review reason';

/** A source with a window and nothing else: the request never opens a snapshot. */
const windowOnly: RestoreSource = {
  kind: 'fake',
  window: async () => new Date(0),
  open: () => Promise.reject(new RestoreSourceError('source_unavailable', 'not in this test')),
  reopen: () => Promise.reject(new RestoreSourceError('source_unavailable', 'not in this test')),
  close: async () => {},
  sweep: async () => 0,
};

let t: RestoreTestTenant;
let owner: RestoreStaff;

const platformSql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (conn) => conn.query<R>(text, params));

beforeAll(async () => {
  [t, owner] = await Promise.all([seedRestoreTenant('q'), restoreStaffOwner()]);
}, HOOK_MS);

afterAll(async () => {
  if (t) {
    await platformSql('delete from platform.tenant_restore_runs where tenant_id = $1::uuid', [
      t.tenantId,
    ]);
  }
}, HOOK_MS);

describe('a request whose tenant entry fails', () => {
  it('ends the run failed internal with its tenant entry and its staff row', async () => {
    const at = new Date(Date.now() - 120_000);
    await expect(
      requestRun({ tenantId: t.tenantId, at, reason: REASON }, owner.actor(), {
        source: windowOnly,
        events: () => [{ topic: '', payload: {} }],
      }),
    ).rejects.toThrow();

    const runs = await platformSql<{ id: string; state: string; error_code: string | null }>(
      `select id::text as id, state, error_code from platform.tenant_restore_runs
        where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    expect(runs.map((r) => [r.state, r.error_code])).toEqual([['failed', 'internal']]);
    const runId = (runs[0] as { id: string }).id;

    const entries = await getTenantDb(t.tenantId, 'admin').read((tx) =>
      tx.query(
        `select action, detail, actor_staff_id::text as staff from tenant.audit_log
          where tenant_id = $1::uuid and object_id = $2 order by at, id`,
        [t.tenantId, runId],
      ),
    );
    expect(entries.map((e) => [e.action, e.detail, e.staff])).toEqual([
      ['tenant.restore.failed', { runId, code: 'internal' }, owner.staffId],
    ]);
    // The tenant's entry never carries the staff reason.
    expect(JSON.stringify(entries)).not.toContain(REASON);

    const staffRows = await withConn('admin', 'platform', (conn) =>
      conn.query(
        `select staff_id::text as staff_id, target, detail from platform.staff_audit
          where action = 'tenantRestore.finished' and detail->>'runId' = $1`,
        [runId],
      ),
    );
    expect(staffRows).toHaveLength(1);
    expect(staffRows[0]?.staff_id).toBe(owner.staffId);
    expect(staffRows[0]?.target).toBe(t.tenantId);
    expect(staffRows[0]?.detail).toMatchObject({
      runId,
      state: 'failed',
      dryRun: true,
      code: 'internal',
    });
  });

  it('says so when a deletion that began closed the database, and leaves no run open', async () => {
    const operation = newId();
    const setState = (state: string) =>
      withConn('migrator', 'tenant', (conn) =>
        conn.query('select hosting.set_state($1::uuid, $2, null)', [t.tenantId, state]),
      );
    const ask = () =>
      requestRun(
        { tenantId: t.tenantId, at: new Date(Date.now() - 120_000), reason: REASON },
        owner.actor(),
        { source: windowOnly },
      );
    await setState('read_only');
    try {
      await expect(ask()).rejects.toBeInstanceOf(TenantMovingError);
      await platformSql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
         values ($1::uuid, $2::uuid, 'delete', 'failed', '{"phase": "purge"}')`,
        [operation, t.tenantId],
      );
      await expect(ask()).rejects.toMatchObject({
        name: 'RestoreError',
        kind: 'CONFLICT',
        code: 'deletion_begun',
      });
    } finally {
      await setState('active');
      await platformSql('delete from platform.tenant_operations where id = $1::uuid', [operation]);
    }
    const runs = await platformSql(
      `select state, error_code from platform.tenant_restore_runs
        where tenant_id = $1::uuid order by id desc limit 2`,
      [t.tenantId],
    );
    expect(runs).toEqual([
      { state: 'failed', error_code: 'deletion_begun' },
      { state: 'failed', error_code: 'internal' },
    ]);
  });

  it('keeps another failure what it is, though a deletion of the tenant began', async () => {
    const operation = newId();
    await platformSql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
       values ($1::uuid, $2::uuid, 'delete', 'failed', '{"phase": "purge"}')`,
      [operation, t.tenantId],
    );
    try {
      const failure = await requestRun(
        { tenantId: t.tenantId, at: new Date(Date.now() - 120_000), reason: REASON },
        owner.actor(),
        { source: windowOnly, events: () => [{ topic: '', payload: {} }] },
      ).then(
        () => null,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(Error);
      expect(failure).not.toMatchObject({ code: 'deletion_begun' });
    } finally {
      await platformSql('delete from platform.tenant_operations where id = $1::uuid', [operation]);
    }
    const [run] = await platformSql(
      `select state, error_code from platform.tenant_restore_runs
        where tenant_id = $1::uuid order by id desc limit 1`,
      [t.tenantId],
    );
    expect(run).toEqual({ state: 'failed', error_code: 'internal' });
  });
});
