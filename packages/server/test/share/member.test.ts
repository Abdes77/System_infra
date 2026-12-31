// `tenantMemberByEmail` (step TAS5S06): whether an address belongs to a member of this workspace,
// read from the sign-in tables as they stand now.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { createAuth, findOrCreateUser, tenantMemberByEmail } from '../../src/auth/index.ts';
import { seedTenant } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { endMembership } from './support.ts';

const auth = createAuth({ sendCode: async () => {}, sendInvitation: async () => {} });
const address = (who: string) => `${unique(who)}@example.test`;
const ada = address('ada');
const bob = address('bob');
const stranger = address('cyd');

let here: { tenantId: string; users: Record<string, string> };
let there: { tenantId: string; users: Record<string, string> };

const invite = (tenantId: string, email: string, inviterId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into auth.invitation
         (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
      [newId(), tenantId, email, inviterId],
    ),
  );

beforeAll(async () => {
  here = await seedTenant({ subdomain: unique('mail'), plan: 'standard', users: [ada, bob] });
  there = await seedTenant({ subdomain: unique('mail'), plan: 'standard', users: [stranger] });
});

const find = (email: string, tenantId = here.tenantId) =>
  tenantMemberByEmail(tenantId, email, auth);

describe('member or not', () => {
  it('finds a member by the address, with the row `tenantMember` gives', async () => {
    expect(await find(ada)).toMatchObject({ userId: here.users[ada], email: ada });
  });

  it('finds the same member for another spelling of the address', async () => {
    expect(await find(ada.toUpperCase())).toMatchObject({ userId: here.users[ada] });
  });

  it('ignores blanks around the address and none inside it', async () => {
    expect(await find(` \t${ada} \n`)).toMatchObject({ userId: here.users[ada] });
    expect(await find(ada.replace('@', ' @'))).toBeNull();
    expect(await find('   ')).toBeNull();
    expect(await find('')).toBeNull();
  });

  it('is null for a member of another tenant only', async () => {
    expect(await find(stranger)).toBeNull();
    expect(await find(stranger, there.tenantId)).toMatchObject({ userId: there.users[stranger] });
  });

  it('is null for an invited person who has not accepted, with or without a user', async () => {
    const invited = address('invited');
    await invite(here.tenantId, invited, here.users[ada] as string);
    await invite(here.tenantId, stranger, here.users[ada] as string);
    expect(await find(invited)).toBeNull();
    expect(await find(stranger)).toBeNull();
    await findOrCreateUser(invited);
    expect(await find(invited)).toBeNull();
  });

  it('is null for an address nobody has', async () => {
    expect(await find(address('nobody'))).toBeNull();
  });

  it('is null for a member removed a moment ago', async () => {
    expect(await find(bob)).not.toBeNull();
    await endMembership(here.tenantId, here.users[bob] as string);
    expect(await find(bob)).toBeNull();
  });
});
