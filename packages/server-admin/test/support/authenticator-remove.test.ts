// `signin.authenticatorRemove` (docs/design/part-05.md 2.10 "Recovery" and 4.7; step T05S10): a
// person who lost their authenticator and their backup codes asks support, and staff holding
// `tenants.write` (only the `owner` role) remove it. The person is named through a workspace they
// are a member of; anyone else is refused as not found. The removal deletes the `auth.two_factor`
// row, sets `two_factor_enabled` false and ends every session of the person, in every workspace,
// in one transaction with the staff audit row; then the person gets the notice "removed by
// support". The person's memberships (here and in their other workspace) stay as they were.
import { STAFF_ROLES } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { readFakeInbox } from '@erp/server/adapters';
import { emailText } from '@erp/server/emails';
import { seedTenant } from '@erp/server/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

const app = staffApp();
const SUBJECT = emailText('securityNotice.authenticatorRemovedBySupport.subject', 'en');

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Gives the person an enrolled authenticator, as the client's two-factor plugin leaves it. */
async function enrol(userId: string): Promise<void> {
  await sql(
    `insert into auth.two_factor (id, user_id, secret, backup_codes, verified)
     values ($1::uuid, $2::uuid, 'encrypted-secret', 'encrypted-backup-codes', true)`,
    [newId(), userId],
  );
  await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [userId]);
}

/** A session of the person: on a workspace host (`tenantId`) or on the platform address (null). */
async function session(userId: string, tenantId: string | null): Promise<string> {
  const id = newId();
  await sql(
    `insert into auth.session (id, token, user_id, tenant_id, expires_at, updated_at, methods)
     values ($1::uuid, $2, $3::uuid, $4::uuid, now() + interval '1 hour', now(), '{email-code,totp}')`,
    [id, `token-${id}`, userId, tenantId],
  );
  return id;
}

async function stateOf(userId: string) {
  const [user] = await sql(
    'select two_factor_enabled as enabled from auth."user" where id = $1::uuid',
    [userId],
  );
  const factors = await sql('select 1 from auth.two_factor where user_id = $1::uuid', [userId]);
  const sessions = await sql('select id::text as id from auth.session where user_id = $1::uuid', [
    userId,
  ]);
  const members = await sql(
    'select organization_id::text as tenant from auth.member where user_id = $1::uuid order by 1',
    [userId],
  );
  return {
    enabled: user?.enabled === true,
    authenticator: factors.length > 0,
    sessions: sessions.map((r) => String(r.id)).sort(),
    tenants: members.map((r) => String(r.tenant)),
  };
}

const auditOf = (staffId: string) =>
  sql(
    `select action, target, detail from platform.staff_audit where staff_id = $1 order by at, id`,
    [staffId],
  );

const noticesTo = async (email: string) =>
  (await readFakeInbox(email)).filter((m) => m.subject === SUBJECT);

describe('signin.authenticatorRemove', () => {
  const owner = `${unique('owner')}@example.test`;
  const member = `${unique('member')}@example.test`;
  const outsider = `${unique('outsider')}@example.test`;
  let tenant: Awaited<ReturnType<typeof seedTenant>>;
  let other: Awaited<ReturnType<typeof seedTenant>>;
  let ownerStaff: StaffTestSession;
  let supportStaff: StaffTestSession;

  beforeAll(async () => {
    tenant = await seedTenant({
      subdomain: unique('arm'),
      plan: 'standard',
      users: [owner, member],
    });
    // The member is in a second workspace too; the outsider only there.
    other = await seedTenant({
      subdomain: unique('aro'),
      plan: 'standard',
      users: [outsider, member],
    });
    ownerStaff = await signInStaff('owner');
    supportStaff = await signInStaff('support');
  });

  const remove = (staff: StaffTestSession, input: Record<string, unknown>) =>
    app.call('signin.authenticatorRemove', input, staff.cookie);

  it('needs tenants.write, which only the owner role holds', () => {
    expect(STAFF_ROLES.owner).toContain('tenants.write');
    expect(STAFF_ROLES.support).not.toContain('tenants.write');
  });

  it('support is refused: nothing is deleted, no audit row, no email', async () => {
    const userId = tenant.users[member] as string;
    await enrol(userId);
    const s = await session(userId, tenant.tenantId);
    const res = await remove(supportStaff, { tenantId: tenant.tenantId, userId });
    expect(res.status).toBe(403);
    expect(await stateOf(userId)).toMatchObject({
      enabled: true,
      authenticator: true,
      sessions: [s],
    });
    expect(await auditOf(supportStaff.staffId)).toEqual([]);
    expect(await noticesTo(member)).toEqual([]);
    await sql('delete from auth.two_factor where user_id = $1::uuid', [userId]);
    await sql('delete from auth.session where user_id = $1::uuid', [userId]);
  });

  it('a user who is not a member of that tenant is not found, and nothing changes', async () => {
    const outsiderId = other.users[outsider] as string;
    await enrol(outsiderId);
    const s = await session(outsiderId, other.tenantId);
    const before = (await auditOf(ownerStaff.staffId)).length;
    // The outsider is a member of `other`, not of `tenant`.
    const res = await remove(ownerStaff, { tenantId: tenant.tenantId, userId: outsiderId });
    expect(res.status).toBe(404);
    expect(res.data).toMatchObject({ code: 'NOT_FOUND' });
    // An unknown tenant looks the same.
    const unknown = await remove(ownerStaff, { tenantId: newId(), userId: outsiderId });
    expect(unknown.status).toBe(404);
    expect(await stateOf(outsiderId)).toMatchObject({
      enabled: true,
      authenticator: true,
      sessions: [s],
    });
    expect(await auditOf(ownerStaff.staffId)).toHaveLength(before);
    expect(await noticesTo(outsider)).toEqual([]);
  });

  it('malformed ids are a validation error', async () => {
    const res = await remove(ownerStaff, { tenantId: 'x', userId: 'y' });
    expect(res.status).toBe(422);
    expect(res.data).toMatchObject({ code: 'VALIDATION' });
  });

  it('the owner removes it: the authenticator, the flag and every session of the person go, the audit row and the email are written', async () => {
    const userId = tenant.users[member] as string;
    const ownerId = tenant.users[owner] as string;
    await enrol(userId);
    await session(userId, tenant.tenantId);
    await session(userId, other.tenantId);
    await session(userId, null);
    const ownersSession = await session(ownerId, tenant.tenantId);
    const before = await stateOf(userId);
    expect(before).toMatchObject({ enabled: true, authenticator: true });
    expect(before.sessions).toHaveLength(3);
    expect(before.tenants).toEqual([tenant.tenantId, other.tenantId].sort());

    const res = await remove(ownerStaff, { tenantId: tenant.tenantId, userId });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ removed: true, sessionsEnded: 3 });

    // Deleted: the authenticator and every session, in both workspaces and on the platform address.
    // Kept: the memberships of both workspaces, and other people's sessions.
    expect(await stateOf(userId)).toEqual({
      enabled: false,
      authenticator: false,
      sessions: [],
      tenants: before.tenants,
    });
    expect((await stateOf(ownerId)).sessions).toEqual([ownersSession]);

    const audit = await auditOf(ownerStaff.staffId);
    expect(audit.at(-1)).toMatchObject({
      action: 'signin.authenticatorRemove',
      target: `tenant:${tenant.tenantId}`,
      detail: { input: { tenantId: tenant.tenantId, userId }, removed: true, sessionsEnded: 3 },
    });

    const notices = await noticesTo(member);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ to: member, tenantId: null });
    expect(notices[0]?.text).toContain('support');
  });

  it('again, with no authenticator left: removed false, nothing ended, no second email', async () => {
    const userId = tenant.users[member] as string;
    const s = await session(userId, tenant.tenantId);
    const res = await remove(ownerStaff, { tenantId: tenant.tenantId, userId });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ removed: false, sessionsEnded: 0 });
    expect((await stateOf(userId)).sessions).toEqual([s]);
    expect(await noticesTo(member)).toHaveLength(1);
    expect((await auditOf(ownerStaff.staffId)).at(-1)).toMatchObject({
      action: 'signin.authenticatorRemove',
      detail: { removed: false, sessionsEnded: 0 },
    });
  });
});
