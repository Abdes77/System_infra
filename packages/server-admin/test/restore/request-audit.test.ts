// The independent review of track TRST1 (TRST1S12, design part 38 section 5, item "Audit"): a run
// that `requestRun` ends `failed` `internal` at once, because the tenant's
// `tenant.restore.requested` entry could not be written, still leaves its end in both logs, as
// every failed run does (design 4.4): the tenant's `tenant.restore.failed` entry (when the tenant's
// database takes it) and the staff row `tenantRestore.finished` of the requester. Before the fix
// the run row was the only trace. The request's change is made to fail with an event without a
// topic (`commitChange` refuses it inside the change, so nothing of it is written); no snapshot is
// needed, since the request reads only the source's window.
import { getTenantDb } from '@erp/db';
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
});
