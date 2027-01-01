// Invitations and acceptances at one moment keep the seat limit (finding E7 of chain F's review of
// money): the seats are counted and the row is written in one step per tenant (../../src/auth/seats.ts).
//   1. `members.invite`: as many answer 200 as seats are free, the others SEAT_LIMIT with the
//      numbers of the moment they were refused; the day's number of invitations holds too;
//   2. `/organization/accept-invitation`: as many join as the limit allows; who is refused keeps an
//      open invitation;
//   3. more requests at once than the platform pool has connections do not wait for each other.
import { createTestTenant, withConn } from '@erp/db/testing';
import { createRoleCache } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  authRouter,
  createAuth,
  inviteMember,
  provisionOrganization,
} from '../../src/auth/index.ts';
import { testApp } from '../../src/testing.ts';
import { codeBox, cookieOf, post, sql, unique } from '../auth/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

const TIMEOUT = 60_000;

describe('members.invite at one moment', () => {
  let ws: Workspace;
  const admin = () =>
    testApp({ roles: createRoleCache({ ttlMs: 0 }) }).as(ws.members.admin.session, ws.host);
  const seats = async () =>
    (await answer<{ seats: { used: number; limit: number | null } }>(admin().call('members.list')))
      .data.seats;
  const limitSeats = (limits: Record<string, number>) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::text::jsonb)
         on conflict (tenant_id) do update set limits = excluded.limits`,
        [ws.tenantId, JSON.stringify(limits)],
      ),
    );
  const inviteAtOnce = (n: number) => {
    const as = admin();
    return Promise.all(
      Array.from({ length: n }, () =>
        answer(as.call('members.invite', { email: `${unique('race')}@example.test`, roleIds: [] })),
      ),
    );
  };

  beforeAll(async () => {
    ws = await crmWorkspace();
  }, TIMEOUT);

  it(
    'gives out the free seats and no more',
    async () => {
      const { used } = await seats();
      const limit = used + 2;
      await limitSeats({ seats: limit });
      const answers = await inviteAtOnce(12);
      expect(answers.filter((a) => a.status === 200)).toHaveLength(2);
      for (const refused of answers.filter((a) => a.status !== 200)) {
        expect(refused.data).toMatchObject({ code: 'SEAT_LIMIT', data: { used: limit, limit } });
      }
      expect(await seats()).toEqual({ used: limit, limit });
    },
    TIMEOUT,
  );

  it(
    'keeps the number of invitations a day',
    async () => {
      await limitSeats({});
      // 48 of the 50 of a day are made; revoked ones count, so they take no seat here.
      const [made] = await sql(
        'select count(*)::int as n from auth.invitation where organization_id = $1::uuid',
        [ws.tenantId],
      );
      await sql(
        `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
         select gen_random_uuid(), $1::uuid, 'day-' || i || '@example.test', 'member', 'canceled',
                now() + interval '1 day', $2::uuid
           from generate_series(1, $3::int) i`,
        [ws.tenantId, ws.members.admin.userId, 48 - Number(made?.n)],
      );
      const answers = await inviteAtOnce(8);
      expect(answers.filter((a) => a.status === 200)).toHaveLength(2);
      for (const refused of answers.filter((a) => a.status !== 200)) {
        expect(refused.data).toMatchObject({
          data: { issues: [{ path: 'email', code: 'rate_limited' }] },
        });
      }
    },
    TIMEOUT,
  );
});

describe('accepting invitations at one moment', () => {
  it(
    'takes as many members as the limit allows; the others keep their invitation',
    async () => {
      const LIMIT = 3;
      const box = codeBox();
      const auth = createAuth({
        sendCode: box.sendCode,
        sendInvitation: async () => {},
        seatLimit: async () => LIMIT,
      });
      const router = authRouter(auth);
      const signIn = async (host: string, email: string) => {
        await router.fetch(
          post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
        );
        const res = await router.fetch(
          post(host, '/sign-in/email-otp', { email, otp: box.codes.get(email) }),
        );
        expect(res.status).toBe(200);
        const { user } = (await res.json()) as { user: { id: string } };
        const cookie = cookieOf(res);
        return { cookie, userId: user.id, headers: new Headers({ cookie }) };
      };
      const tenant = await createTestTenant();
      const owner = await signIn(tenant.host, `${unique('raceowner')}@example.test`);
      await provisionOrganization(tenant.tenantId, 'Race', owner.userId, auth);
      const people: { cookie: string; invitationId: string }[] = [];
      for (let i = 0; i < 8; i += 1) {
        const email = `${unique('racer')}@example.test`;
        const invitation = await inviteMember(owner.headers, tenant.tenantId, email, [], auth);
        const { cookie } = await signIn(tenant.host, email);
        people.push({ cookie, invitationId: invitation.id });
      }
      const answers = await Promise.all(
        people.map(async ({ cookie, invitationId }) => {
          const res = await router.fetch(
            post(tenant.host, '/organization/accept-invitation', { invitationId }, cookie),
          );
          return { status: res.status, body: (await res.json()) as { code?: string } };
        }),
      );
      const [members] = await sql(
        'select count(*)::int as n from auth.member where organization_id = $1::uuid',
        [tenant.tenantId],
      );
      expect(Number(members?.n)).toBe(LIMIT);
      expect(answers.filter((a) => a.status === 200)).toHaveLength(LIMIT - 1);
      for (const refused of answers.filter((a) => a.status !== 200)) {
        expect(refused.status).toBe(403);
        expect(refused.body.code).toBe('ORGANIZATION_MEMBERSHIP_LIMIT_REACHED');
      }
      const [open] = await sql(
        `select count(*)::int as n from auth.invitation
          where organization_id = $1::uuid and status = 'pending'`,
        [tenant.tenantId],
      );
      expect(Number(open?.n)).toBe(people.length - (LIMIT - 1));
    },
    TIMEOUT,
  );
});
