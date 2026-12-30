// A tenant that takes payments and has people with roles of their own (step TWS9S09): for the
// attacks (../isolation/payments.test.ts) and the permission matrix of tenant payments
// (packages/permissions/test/matrix/part-45-payments.test.ts), which call the app as somebody.
import { commitVersion } from '@erp/config/server';
import { type Actor, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { RoleGrants } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { seedTenant, signInAs, type TestSession } from '../../src/testing.ts';
import { giveAccount, type PayingTenant, type PaymentsRig, setPayments } from './support.ts';

const seedActor: Actor = { userId: null, staffId: null, requestId: 'payments-office' };

export interface Office<Who extends string> extends PayingTenant {
  sessions: Record<Who, TestSession>;
}

/**
 * A tenant on a plan of its own, with tenant payments on, an account that is ready, and one
 * signed-in member for each entry of `people`, whose role holds the grants given there and nothing
 * else.
 */
export async function officeOf<Who extends string>(
  rig: PaymentsRig,
  subdomain: string,
  people: Record<Who, RoleGrants>,
): Promise<Office<Who>> {
  const members = (Object.entries(people) as [Who, RoleGrants][]).map(([who, grants]) => ({
    ...{ who, grants, roleId: newId() },
    email: `${who}.${subdomain}@office.example.test`,
  }));
  const seeded = await seedTenant({
    subdomain,
    plan: 'payments-office',
    users: members.map((m) => m.email),
  });
  const { tenantId, host } = seeded;
  const db = getTenantDb(tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: members.map(({ who, grants, roleId }) => ({
        ...{ id: roleId, kind: 'role' as const, key: `x_${who}`, rev: 1 },
        body: { name: { en: who }, grants, rules: {} },
      })),
    },
  });
  for (const { email, roleId } of members) {
    await setUserRoles(db, seedActor, seeded.users[email] as string, [roleId]);
  }
  await setPayments(tenantId, true);
  const accountId = await giveAccount(rig, tenantId);
  const sessions = await Promise.all(
    members.map(async ({ who, email }) => [who, await signInAs(email, host)] as const),
  );
  return {
    ...{ tenantId, host, db, accountId },
    sessions: Object.fromEntries(sessions) as Record<Who, TestSession>,
  };
}

/** The people of these sessions proved who they are this many minutes ago. */
export async function signedInAgo(
  sessions: readonly { cookie: string }[],
  minutes: number,
): Promise<void> {
  const tokens = sessions.map(
    ({ cookie }) => decodeURIComponent(cookie.split('=')[1] ?? '').split('.')[0],
  );
  const rows = await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `update auth.session set authenticated_at = now() - make_interval(mins => $2::int)
        where token = any($1::text[]) returning id`,
      [tokens, minutes],
    ),
  );
  if (rows.length !== sessions.length) throw new Error(`${rows.length} sessions were changed`);
}
