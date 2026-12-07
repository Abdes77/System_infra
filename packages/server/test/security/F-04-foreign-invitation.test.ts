// F-04 (docs/security/findings.json): an invitation id travels in an email link; a signed-in user
// who is not its recipient cannot accept it, even on the host of its workspace. Nothing is written
// by the refusal, and the recipient can still accept it afterwards.
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  authRouter,
  createAuth,
  inviteMember,
  provisionOrganization,
} from '../../src/auth/index.ts';
import { codeBox, cookieOf, post, sql, unique } from '../auth/support.ts';

const box = codeBox();
const invited: string[] = [];
const auth = createAuth({
  sendCode: box.sendCode,
  sendInvitation: async (m) => void invited.push(m.invitationId),
  seatLimit: async () => 100,
});
const router = authRouter(auth);

async function signIn(host: string, email: string) {
  await router.fetch(post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }));
  const res = await router.fetch(
    post(host, '/sign-in/email-otp', { email, otp: box.codes.get(email) }),
  );
  expect(res.status).toBe(200);
  const { user } = (await res.json()) as { user: { id: string } };
  const cookie = cookieOf(res);
  return { cookie, userId: user.id, headers: new Headers({ cookie }) };
}

async function auditOf(tenant: { tenantId: string; target: string }) {
  return withConn('admin', tenant.target as never, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query(
      `select action, object_id::text as object from tenant.audit_log order by at, action`,
    );
    await c.query('commit');
    return rows;
  });
}

const membersOf = async (tenantId: string, userId: string) =>
  sql('select id from auth.member where organization_id = $1 and user_id = $2', [tenantId, userId]);

describe('F-04: an invitation is accepted only by its recipient', () => {
  it('F-04: a signed-in user who is not the recipient gets 403 on the workspace host; nothing is written; the recipient can still accept', async () => {
    const tenant = await createTestTenant();
    const owner = await signIn(tenant.host, `${unique('f04owner')}@example.test`);
    await provisionOrganization(tenant.tenantId, 'Invites', owner.userId, auth);
    const recipient = `${unique('f04x')}@example.test`;
    const invitation = await inviteMember(owner.headers, tenant.tenantId, recipient, [], auth);
    expect(invited).toContain(invitation.id);

    const stranger = await signIn(tenant.host, `${unique('f04y')}@example.test`);
    const auditBefore = await auditOf(tenant);
    const refused = await router.fetch(
      post(
        tenant.host,
        '/organization/accept-invitation',
        { invitationId: invitation.id },
        stranger.cookie,
      ),
    );
    expect(refused.status).toBe(403);
    expect(await membersOf(tenant.tenantId, stranger.userId)).toEqual([]);
    expect(await auditOf(tenant)).toEqual(auditBefore);
    const [open] = await sql('select status from auth.invitation where id = $1', [invitation.id]);
    expect(open?.status).toBe('pending');

    const x = await signIn(tenant.host, recipient);
    const accepted = await router.fetch(
      post(
        tenant.host,
        '/organization/accept-invitation',
        { invitationId: invitation.id },
        x.cookie,
      ),
    );
    expect(accepted.status).toBe(200);
    expect(await membersOf(tenant.tenantId, x.userId)).toHaveLength(1);
    expect((await auditOf(tenant)).map((r) => r.action)).toContain('invitation.accept');
    await purgeTenant(tenant.tenantId);
  });
});
