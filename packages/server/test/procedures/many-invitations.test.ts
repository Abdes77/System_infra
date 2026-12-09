// A workspace that has made more than 100 invitations (found by the Fable review of T01AS07).
// The sign-in library answers `listInvitations` with at most 100 invitations of any status,
// oldest first, and a workspace keeps every invitation it ever made (accepted, cancelled,
// expired). From the 101st on, an open invitation was missing from `members.list` and
// `members.revokeInvitation` answered 404 for it: an invitation sent to a wrong address stayed
// acceptable for its seven days and held its seat. Both cases failed before the repair.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { inviteMember, listInvitations } from '../../src/auth/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

interface Listing {
  invitations: { id: string; email: string }[];
  seats: { used: number };
}

const app = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });

/** `count` invitations of the workspace that are no longer open, made two days ago. */
async function pastInvitations(tenantId: string, inviterId: string, count: number): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (let i = 0; i < count; i += 1) {
      await c.query(
        `insert into auth.invitation
           (id, organization_id, email, role, status, expires_at, created_at, inviter_id)
         values ($1::uuid, $2::uuid, $3, 'member', $4, now() + interval '6 days',
                 now() - interval '2 days', $5::uuid)`,
        [
          newId(),
          tenantId,
          `${unique('past')}@example.test`,
          i % 2 === 0 ? 'canceled' : 'accepted',
          inviterId,
        ],
      );
    }
  });
}

describe('a workspace with more than 100 invitations', () => {
  let ws: Workspace;
  let other: Awaited<ReturnType<typeof seedTenant>>;
  const boss = `${unique('miboss')}@example.test`;

  beforeAll(async () => {
    ws = await crmWorkspace();
    await pastInvitations(ws.tenantId, ws.members.admin.userId, 100);
    other = await seedTenant({ subdomain: unique('mi'), plan: 'standard', users: [boss] });
  }, 120_000);

  const admin = (a: ReturnType<typeof app>) => a.as(ws.members.admin.session, ws.host);

  it('lists the newest open invitation, and revoking it frees its seat', async () => {
    const a = app();
    const email = `${unique('fresh')}@example.test`;
    const before = (await answer<Listing>(admin(a).call('members.list'))).data.seats.used;
    const made = await answer<{ id: string }>(
      admin(a).call('members.invite', { email, roleIds: [] }),
    );
    expect(made.status).toBe(200);

    const listed = await answer<Listing>(admin(a).call('members.list'));
    expect(listed.data.invitations).toMatchObject([{ id: made.data.id, email }]);
    expect(listed.data.seats.used).toBe(before + 1);

    const revoked = await admin(a).call('members.revokeInvitation', { invitationId: made.data.id });
    expect(revoked.status).toBe(200);
    const after = await answer<Listing>(admin(a).call('members.list'));
    expect(after.data.invitations).toEqual([]);
    expect(after.data.seats.used).toBe(before);
  }, 60_000);

  it('lists every open invitation past the hundredth, newest first, and none of another workspace', async () => {
    const a = app();
    const mine: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const made = await answer<{ id: string }>(
        admin(a).call('members.invite', {
          email: `${unique('open')}@example.test`,
          roleIds: [],
        }),
      );
      expect(made.status).toBe(200);
      mine.unshift(made.data.id);
    }
    // The other workspace is past its hundredth invitation too, with one open.
    const bossId = other.users[boss] as string;
    await pastInvitations(other.tenantId, bossId, 100);
    const bossHeaders = new Headers({
      cookie: (await signInAs(boss, other.host)).cookie,
      host: other.host,
    });
    const theirs = await inviteMember(
      bossHeaders,
      other.tenantId,
      `${unique('theirs')}@example.test`,
      [],
    );

    const headers = new Headers({ cookie: ws.members.admin.session.cookie, host: ws.host });
    expect((await listInvitations(headers, ws.tenantId)).map((i) => i.id)).toEqual(mine);
    expect((await listInvitations(bossHeaders, other.tenantId)).map((i) => i.id)).toEqual([
      theirs.id,
    ]);
    // The library still decides who may ask: a member of one workspace not for the other.
    await expect(listInvitations(headers, other.tenantId)).rejects.toMatchObject({
      reason: 'forbidden',
    });
    const foreign = await admin(a).call('members.revokeInvitation', {
      invitationId: theirs.id,
    });
    expect(foreign.status).toBe(404);
  }, 60_000);
});
