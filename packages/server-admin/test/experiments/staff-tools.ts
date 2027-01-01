// What the software tests of the staff procedures of the tests with real visitors share: an answer or a
// refusal and the audit rows it left (procedures.test.ts, procedures-policy.test.ts); for the attacks
// (permissions.test.ts, figures-permissions.test.ts) a member of the staff, the records of a look, and
// the sessions of a tenant's own app.
import { AUDIT_LOG_SOURCE, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createSupportSession } from '@erp/server/auth';
import { signInAs } from '@erp/server/testing';
import { expect } from 'vitest';
import { redeemedSupportHandoff } from '../../../server/test/notifications/support.ts';
import { tableRolePermissions } from '../../src/staff-roles.ts';
import type { AdminTestApp } from '../../src/testing.ts';
import { adminTestApp } from '../staff-tasks/beside.ts';

type Json = Record<string, unknown>;
type App = Pick<AdminTestApp, 'call'>;

/** What `experiments.<procedure>` answers; fails on a refusal. */
export async function answerOf<T = Json>(app: App, procedure: string, input: unknown): Promise<T> {
  const { status, data } = await app.call(`experiments.${procedure}`, input);
  expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
  return data as T;
}

/** What a refusal says: its code, then its reason or its issues as `path code`. */
export async function refusalOf(app: App, procedure: string, input: unknown): Promise<string[]> {
  const { status, data } = await app.call(`experiments.${procedure}`, input);
  expect(status, `${procedure} was not refused`).toBeGreaterThanOrEqual(400);
  const { code, data: more } = data as {
    code: string;
    data?: { reason?: string; issues?: { path: string; code: string }[] };
  };
  return [
    code,
    ...(more?.reason ? [more.reason] : []),
    ...(more?.issues ?? []).map((i) => `${i.path} ${i.code}`),
  ];
}

/** The staff audit rows of a member of the staff but the records of a look and the tasks, the oldest first. */
export const staffRowsOf = (staffId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ action: string; target: string; detail: Json }>(
      `select action, target, detail from platform.staff_audit
        where staff_id = $1::uuid and action <> 'experiments.staff_read'
          and action not like 'staff_task.%' order by id`,
      [staffId],
    ),
  );

/** The rows of the tenant's audit log about a test, or about an apply without one. */
export const tenantRowsOf = (tenantId: string, objectId: string) =>
  getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<Json>(
      `select action, actor_user_id, actor_staff_id::text as staff_id from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and object_id = $2 order by id`,
      [tenantId, objectId],
    ),
  );

/** Someone of the staff with this role of `staff.roles`, whom no log knows yet. */
export function staffMember(roleKey: string) {
  const staffId = newId();
  const app = adminTestApp({
    session: { staffId, roleKey, secondFactor: true },
    rolePermissions: tableRolePermissions(),
    reportError: () => {},
  });
  return {
    staffId,
    call: (procedure: string, input: unknown) => app.call(`experiments.${procedure}`, input),
  };
}

/** The action of the record of a look. */
export const LOOK = 'experiments.staff_read';
/**
 * The row every read of a staff member leaves in the tenant (the runner of the staff tasks), one per task
 * and before anything else of it, the record of the look included.
 */
export const OPENED = 'staff_access.tests_read';
/** The same of a move, also of one that is refused after the tenant was opened. */
export const MOVED = 'staff_access.tests_write';
/** What someone left who left no record. */
export const NOTHING = { staff: [], tenant: [] };

/**
 * The actions a member of the staff left in the staff audit and in the tenant's audit log. The rows of
 * the staff tasks themselves are left out: `tasksOf` (`../staff-tasks/beside.ts`) tells whether there are any.
 */
export async function auditOf(
  tenantId: string,
  staffId: string,
): Promise<{ staff: string[]; tenant: string[] }> {
  const staff = await withConn('migrator', 'platform', (c) =>
    c.query<{ action: string }>(
      `select action from platform.staff_audit
        where staff_id = $1::uuid and action not like 'staff_task.%' order by id`,
      [staffId],
    ),
  );
  const tenant = await getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<{ action: string }>(
      `select action from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and actor_staff_id = $2::uuid order by id`,
      [tenantId, staffId],
    ),
  );
  return { staff: staff.map((r) => r.action), tenant: tenant.map((r) => r.action) };
}

/** Nobody, the owner of a tenant in its own app, and a support session of the staff inside it. */
export async function tenantCookies(t: {
  tenantId: string;
  host: string;
  ownerId: string;
  email: string;
}) {
  const client = await signInAs(t.email, t.host);
  const handoff = await redeemedSupportHandoff(t.ownerId, t.tenantId);
  const support = await createSupportSession(t.ownerId, t.tenantId, handoff.id, handoff.staffId);
  return {
    /** The member of the staff behind the support session. */
    staffId: handoff.staffId,
    cookies: {
      nobody: '',
      client: client.cookie,
      support: support.setCookie.split(';')[0] as string,
    },
  };
}
