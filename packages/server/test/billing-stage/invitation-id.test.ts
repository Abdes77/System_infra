// The before-hook of `POST /organization/accept-invitation` (packages/server/src/auth/instance.ts)
// must find the invitation whenever the library will: the sign-in adapter reads a uuid in any
// letter case, so an id written in upper case names the same invitation. Found by the review of
// T01AS05: the hook tested the id against a lower-case pattern and returned without looking, so
// an upper-case id passed both of its refusals (the read-only stage, and the host of the
// workspace). Each case below failed before the fix.
import { platformApi } from '@erp/db';
import { createTestTenant, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  authRouter,
  createAuth,
  inviteMember,
  provisionOrganization,
} from '../../src/auth/index.ts';
import { codeBox, cookieOf, post, sql, unique } from '../auth/support.ts';
import { APP_HOST } from '../request-path/support.ts';

const DAY = 86_400_000;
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

async function overdueFor(tenantId: string, days: number | null): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [tenantId, days === null ? null : new Date(Date.now() - days * DAY)],
    ),
  );
}

/** A workspace with one open invitation, and its recipient's address. */
async function invited() {
  const tenant = await createTestTenant();
  const owner = await signIn(tenant.host, `${unique('idowner')}@example.test`);
  await provisionOrganization(tenant.tenantId, 'Ids', owner.userId, auth);
  const recipient = `${unique('idrecipient')}@example.test`;
  const invitation = await inviteMember(owner.headers, tenant.tenantId, recipient, [], auth);
  // The spelling under test differs from the stored one and still names the same uuid.
  const upper = invitation.id.toUpperCase();
  expect(upper).not.toBe(invitation.id);
  return { tenant, recipient, invitation, upper };
}

const accept = (host: string, invitationId: string, cookie: string) =>
  router.fetch(post(host, '/organization/accept-invitation', { invitationId }, cookie));

const membersOf = (tenantId: string, userId: string) =>
  sql('select id from auth.member where organization_id = $1 and user_id = $2', [tenantId, userId]);

const statusOf = async (invitationId: string) =>
  (await sql('select status from auth.invitation where id = $1', [invitationId]))[0]?.status;

describe('accepting an invitation whose id is written in upper case', () => {
  it('is refused in restricted and shut like the stored spelling, and writes no member', async () => {
    const { tenant, recipient, invitation, upper } = await invited();
    const user = await signIn(tenant.host, recipient);

    for (const [stage, days] of [
      ['restricted', 15],
      ['shut', 31],
    ] as const) {
      await overdueFor(tenant.tenantId, days);
      expect((await platformApi().billing_stage(tenant.tenantId)).stage).toBe(stage);
      const refused = await accept(tenant.host, upper, user.cookie);
      expect(refused.status, stage).toBe(402);
      expect(await membersOf(tenant.tenantId, user.userId)).toEqual([]);
      expect(await statusOf(invitation.id)).toBe('pending');
    }

    // Paid up, the same spelling is accepted: the refusals above were the stage's.
    await overdueFor(tenant.tenantId, null);
    expect((await accept(tenant.host, upper, user.cookie)).status).toBe(200);
    expect(await membersOf(tenant.tenantId, user.userId)).toHaveLength(1);
  }, 60_000);

  it("is refused on another workspace's host and on the app host, and writes no member", async () => {
    const { tenant, recipient, invitation, upper } = await invited();
    const other = await createTestTenant();
    const elsewhere = await signIn(other.host, recipient);

    const refused = await accept(other.host, upper, elsewhere.cookie);
    expect(refused.status).toBe(403);
    const onApp = await signIn(APP_HOST, recipient);
    expect((await accept(APP_HOST, upper, onApp.cookie)).status).toBe(403);
    expect(await membersOf(tenant.tenantId, elsewhere.userId)).toEqual([]);
    expect(await statusOf(invitation.id)).toBe('pending');
  }, 60_000);

  it('a text that is no uuid finds no invitation: the library answers, not a server error', async () => {
    const { tenant, recipient, invitation } = await invited();
    const user = await signIn(tenant.host, recipient);
    for (const id of ['not-a-uuid', invitation.id.replaceAll('-', ''), `{${invitation.id}}`, '']) {
      const res = await accept(tenant.host, id, user.cookie);
      expect(res.status, id).toBeGreaterThanOrEqual(400);
      expect(res.status, id).toBeLessThan(500);
    }
    expect(await membersOf(tenant.tenantId, user.userId)).toEqual([]);
    expect(await statusOf(invitation.id)).toBe('pending');
  }, 60_000);
});
