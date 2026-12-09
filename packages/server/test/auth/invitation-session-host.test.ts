// The session rule on the one sign-in route that changes a workspace (docs/contracts/tenancy.md
// §6.2; found by the Fable review of T01AS09). `POST /organization/accept-invitation` is answered
// by the sign-in library, whose session check knows nothing of hosts: a session issued on another
// address (another workspace, `app.<domain>`) and carried over to the invited workspace's host
// passed the hook, which compared only the invitation's workspace with the host. A staff member
// signed in as a person in workspace B could so join that person to workspace A. The hook now
// refuses a session that was not issued for the host's tenant with 401, as the RPC path does.
// The first three cases failed before the repair (the answer was 200 and a member was written).
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  addOrganizationMember,
  authRouter,
  createAuth,
  createSupportSession,
  inviteMember,
  provisionOrganization,
} from '../../src/auth/index.ts';
import { APP_HOST } from '../request-path/support.ts';
import { codeBox, cookieOf, post, sql, unique } from './support.ts';

const box = codeBox();
const auth = createAuth({
  sendCode: box.sendCode,
  sendInvitation: async () => {},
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

/** A workspace with its owner, as provisioning leaves it. */
async function workspace(name: string) {
  const tenant = await createTestTenant();
  const owner = await signIn(tenant.host, `${unique('ishowner')}@example.test`);
  await provisionOrganization(tenant.tenantId, name, owner.userId, auth);
  return { ...tenant, owner };
}

const accept = (host: string, invitationId: string, cookie: string) =>
  router.fetch(post(host, '/organization/accept-invitation', { invitationId }, cookie));

const membersOf = (tenantId: string, userId: string) =>
  sql('select id from auth.member where organization_id = $1 and user_id = $2', [tenantId, userId]);

const statusOf = async (invitationId: string) =>
  (await sql('select status from auth.invitation where id = $1', [invitationId]))[0]?.status;

async function auditCount(tenant: { tenantId: string; target: string }): Promise<number> {
  return withConn('admin', tenant.target as never, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query('select count(*)::int as n from tenant.audit_log');
    await c.query('commit');
    return Number(rows[0]?.n ?? 0);
  });
}

describe('accepting an invitation with a session of another address', () => {
  it("a session issued on workspace B's host is refused on A's host (401); signed in on A, it is accepted", async () => {
    const a = await workspace('A');
    const b = await workspace('B');
    const recipient = `${unique('ishr')}@example.test`;
    const invitation = await inviteMember(a.owner.headers, a.tenantId, recipient, [], auth);
    const onB = await signIn(b.host, recipient);
    const auditBefore = await auditCount(a);

    const refused = await accept(a.host, invitation.id, onB.cookie);
    expect(refused.status).toBe(401);
    expect(await membersOf(a.tenantId, onB.userId)).toEqual([]);
    expect(await statusOf(invitation.id)).toBe('pending');
    expect(await auditCount(a)).toBe(auditBefore);

    // The refusal was the session's: the same person signed in on A's host joins.
    const onA = await signIn(a.host, recipient);
    expect((await accept(a.host, invitation.id, onA.cookie)).status).toBe(200);
    expect(await membersOf(a.tenantId, onA.userId)).toHaveLength(1);
  }, 60_000);

  it("a session of app.<domain> is refused on the workspace's host (401)", async () => {
    const a = await workspace('A');
    const recipient = `${unique('ishr')}@example.test`;
    const invitation = await inviteMember(a.owner.headers, a.tenantId, recipient, [], auth);
    const onApp = await signIn(APP_HOST, recipient);

    expect((await accept(a.host, invitation.id, onApp.cookie)).status).toBe(401);
    expect(await membersOf(a.tenantId, onApp.userId)).toEqual([]);
    expect(await statusOf(invitation.id)).toBe('pending');
  }, 60_000);

  it('a support session of the person in workspace B does not join them to workspace A', async () => {
    const a = await workspace('A');
    const b = await workspace('B');
    const email = `${unique('ishr')}@example.test`;
    const person = await signIn(b.host, email);
    await addOrganizationMember(b.tenantId, person.userId, auth);
    const invitation = await inviteMember(a.owner.headers, a.tenantId, email, [], auth);
    // A support hand-off of a staff member for the person on B, redeemed just now (0122, 0123).
    const handoff = { id: newId(), staffId: newId() };
    const hash = createHash('sha256').update(randomBytes(32).toString('hex')).digest('hex');
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.handoffs
           (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
         values ($1::uuid, $2, 'support', $3::uuid, $4::uuid, $5::uuid,
                 now() + interval '1 minute', now())`,
        [handoff.id, hash, person.userId, b.tenantId, handoff.staffId],
      ),
    );
    const support = await createSupportSession(
      person.userId,
      b.tenantId,
      handoff.id,
      handoff.staffId,
      auth,
    );
    const cookie = support.setCookie.split(';')[0] as string;
    const auditBefore = await auditCount(a);

    expect((await accept(a.host, invitation.id, cookie)).status).toBe(401);
    expect(await membersOf(a.tenantId, person.userId)).toEqual([]);
    expect(await statusOf(invitation.id)).toBe('pending');
    expect(await auditCount(a)).toBe(auditBefore);
  }, 60_000);

  it('the other refusals keep their answers: no session 401, a stranger 403, the wrong host 403', async () => {
    const a = await workspace('A');
    const b = await workspace('B');
    const recipient = `${unique('ishr')}@example.test`;
    const invitation = await inviteMember(a.owner.headers, a.tenantId, recipient, [], auth);

    expect((await accept(a.host, invitation.id, '')).status).toBe(401);
    const stranger = await signIn(a.host, `${unique('ishs')}@example.test`);
    expect((await accept(a.host, invitation.id, stranger.cookie)).status).toBe(403);
    const onB = await signIn(b.host, recipient);
    expect((await accept(b.host, invitation.id, onB.cookie)).status).toBe(403);
    expect(await statusOf(invitation.id)).toBe('pending');
  }, 60_000);
});
