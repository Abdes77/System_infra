// The independent review of track TRST1 (TRST1S12, design part 38 section 5, item "Access
// narrowing"): the tenant's role tables (`user_roles`, `user_group_members`, `user_org_units`)
// are restored with the data, and `tenantRestore.start` asks `confirmAccessChanges` for the users
// its dry run listed in `access.tenantRolesChanged` (design 2.7). A role row changed between the
// dry run and the start was never reviewed: the real run counts again and refuses
// `access_review_required` before anything is staged, whether it was started without the
// confirmation (the dry run's list was empty) or with it (the new user is not in the dry run's
// list). The live role rows stay as they are and the run leaves its audit rows. Before the fix
// the real run went on and gave back the role rows of the restore point unseen. One capture for
// the file (tag `admin-restore-review`), dropped in `afterAll`.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';

const kit = restoreKit('admin-restore-review');
const HOOK_MS = 120_000;
/** A case that runs a dry or real run over the fake source, under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;
const REASON = 'access review restore reason';

let staff: RestoreStaff;
let t: RestoreTestTenant;
let at: Date;
let previewId = '';
/** Users given a role after the restore point (no row of theirs is in the snapshot). */
const userU = newId();
const userV = newId();
const roleId = newId();

/** The target of the tenant's database for `withConn`. */
async function targetOf(tenantId: string): Promise<'tenant' | `tenant:${string}`> {
  const [row] = await withConn('migrator', 'platform', (conn) =>
    conn.query<{ database_id: string }>(
      'select database_id from platform.tenants where id = $1::uuid',
      [tenantId],
    ),
  );
  const id = String(row?.database_id ?? 'main').toLowerCase();
  return id === 'main' ? 'tenant' : `tenant:${id}`;
}

/** Gives `userId` the file's role in the tenant, live (as the migrator, the tenant set). */
async function grantRole(userId: string): Promise<void> {
  await withConn('migrator', await targetOf(t.tenantId), async (conn) => {
    await conn.query('begin');
    try {
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await conn.query(
        `insert into tenant.user_roles (tenant_id, user_id, role_id)
         values ($1::uuid, $2::uuid, $3::uuid)`,
        [t.tenantId, userId, roleId],
      );
      await conn.query('commit');
    } catch (error) {
      await conn.query('rollback');
      throw error;
    }
  });
}

/** The file's users (U, V) holding a role row of the tenant, live. */
async function roleUsers(): Promise<string[]> {
  return getTenantDb(t.tenantId, 'admin').read(async (tx) => {
    const rows = await tx.query<{ user_id: string }>(
      `select user_id::text as user_id from tenant.user_roles
        where tenant_id = $1::uuid and user_id = any($2::uuid[]) order by user_id`,
      [t.tenantId, [userU, userV]],
    );
    return rows.map((r) => r.user_id);
  });
}

async function runToEnd(runId: string): Promise<RestoreRun> {
  const leaseOwner = newId();
  for (let i = 0; i < 20; i++) {
    const r = await advanceRun(runId, { leaseOwner, source: kit.source });
    if (r.done) return (await loadRestoreRun(runId)) as RestoreRun;
  }
  throw new Error('the run did not end');
}

/** The run's tenant entries (actions) and the codes of its staff row `tenantRestore.finished`. */
async function auditOf(runId: string) {
  const entries = await getTenantDb(t.tenantId, 'admin').read((tx) =>
    tx.query<{ action: string; detail: Record<string, unknown> }>(
      `select action, detail from tenant.audit_log
        where tenant_id = $1::uuid and object_kind = 'tenant_restore_run' and object_id = $2
        order by at, id`,
      [t.tenantId, runId],
    ),
  );
  const staffRows = await withConn('admin', 'platform', (conn) =>
    conn.query<{ staff_id: string; detail: Record<string, unknown> }>(
      `select staff_id::text as staff_id, detail from platform.staff_audit
        where action = 'tenantRestore.finished' and detail->>'runId' = $1`,
      [runId],
    ),
  );
  return { entries, staffRows };
}

async function start(confirmAccessChanges: boolean): Promise<string> {
  const { runId } = await requestRun(
    { previewRunId: previewId, confirmSubdomain: t.subdomain, confirmAccessChanges },
    staff.actor(),
    { source: kit.source },
  );
  return runId;
}

async function expectRefused(runId: string): Promise<void> {
  const run = await runToEnd(runId);
  expect([run.state, run.errorCode, run.dryRun, run.swappedAt]).toEqual([
    'failed',
    'access_review_required',
    false,
    null,
  ]);
  const { entries, staffRows } = await auditOf(runId);
  expect(entries.map((e) => [e.action, e.detail])).toEqual([
    ['tenant.restore.requested', { runId, at: at.toISOString(), dryRun: false }],
    ['tenant.restore.failed', { runId, code: 'access_review_required' }],
  ]);
  expect(JSON.stringify(entries)).not.toContain(REASON);
  expect(staffRows).toHaveLength(1);
  expect(staffRows[0]?.staff_id).toBe(staff.staffId);
  expect(staffRows[0]?.detail).toMatchObject({
    runId,
    state: 'failed',
    dryRun: false,
    code: 'access_review_required',
  });
}

beforeAll(async () => {
  await kit.cleanUp();
  [staff, t] = await Promise.all([restoreStaffOwner(), seedRestoreTenant('ar')]);
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);
  // The dry run, while the live role rows are the snapshot's: its list is empty.
  const { runId } = await requestRun(
    { tenantId: t.tenantId, at: at.toISOString(), reason: REASON },
    staff.actor(),
    { source: kit.source },
  );
  const dry = await runToEnd(runId);
  expect([dry.state, dry.errorCode]).toEqual(['done', null]);
  expect((dry.report.access as { tenantRolesChanged?: unknown }).tenantRolesChanged).toEqual([]);
  previewId = runId;
}, HOOK_MS + RUN_CASE_MS);

afterAll(async () => {
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a real run whose role rows changed after its dry run', () => {
  it(
    'started without the confirmation: refused access_review_required, the role row kept',
    async () => {
      await grantRole(userU);
      const runId = await start(false);
      await expectRefused(runId);
      const run = (await loadRestoreRun(runId)) as RestoreRun;
      expect((run.report.access as { tenantRolesChanged?: unknown }).tenantRolesChanged).toEqual([
        userU.toLowerCase(),
      ]);
      expect(await roleUsers()).toEqual([userU.toLowerCase()]);
    },
    RUN_CASE_MS,
  );

  it(
    'started with the confirmation of a dry run that did not list the user: refused too',
    async () => {
      await grantRole(userV);
      const runId = await start(true);
      await expectRefused(runId);
      expect(await roleUsers()).toEqual([userU, userV].map((u) => u.toLowerCase()).sort());
    },
    RUN_CASE_MS,
  );
});
