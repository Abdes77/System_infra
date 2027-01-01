// Who comes back is counted anew (finding TUP5-F6, TUP1S11): every way to become a member takes the
// note `gone_since` off, so somebody who leaves again has 30 days from then, although they arranged
// nothing in between and no run of the sweep met them. `back 1` of sweep.test.ts is the same for
// somebody who did arrange something.
import {
  authDb,
  countLeavingAnew,
  getTenantDb,
  type JsonObject,
  personalUser,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { authPhase } from '../../../server-admin/src/restore/access.ts';
import type { PhaseContext } from '../../../server-admin/src/restore/engine.ts';
import {
  addOrganizationMember,
  authRouter,
  createAuth,
  findOrCreateUser,
  inviteMember,
  isMember,
  provisionOrganization,
  removeOrganizationMember,
} from '../../src/auth/index.ts';
import { NAVIGATION, readLayouts, writeLayout } from '../../src/personal/layouts.ts';
import { layoutPart } from '../../src/personal/parts/layout.ts';
import { provisionUser } from '../../src/scim/provision.ts';
import { saveSsoConnection } from '../../src/sso/connections.ts';
import { ensureMembership } from '../../src/sso/membership.ts';
import { seedTenant } from '../../src/testing.ts';
import { codeBox, cookieOf, post } from '../auth/support.ts';
import { rowsOf } from '../notifications/support.ts';
import { unique } from '../request-path/support.ts';
import { ownChange } from './support.ts';
import {
  daysAgo,
  dropQueue,
  NOW,
  openQueue,
  runSweep,
  type SweepTenant,
  seedUsers,
  stateOf,
  sweepTenant,
} from './sweep-support.ts';

beforeAll(async () => {
  await openQueue();
}, 60_000);
afterAll(dropQueue);

const DAY = 86_400_000;
const after = (days: number) => new Date(NOW.getTime() + days * DAY);
const setup = { userId: null, staffId: null, requestId: 'return-tests' };
const box = codeBox();
const auth = createAuth({ sendCode: box.sendCode, sendInvitation: async () => {} });
const router = authRouter(auth);

/** Somebody with an account and an address of their own, who is no member of any tenant. */
async function somebody(): Promise<{ id: string; email: string }> {
  const email = `${unique('return')}@example.test`;
  return { id: await findOrCreateUser(email), email };
}

async function signIn(host: string, email: string): Promise<string> {
  await router.fetch(post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }));
  const code = { email, otp: box.codes.get(email) };
  const res = await router.fetch(post(host, '/sign-in/email-otp', code));
  expect(res.status).toBe(200);
  return cookieOf(res);
}

/** Every row of the tenant's `personal_users`, whole, by user. */
const wholeRows = (tenantId: string) =>
  rowsOf<Record<string, unknown>>(
    tenantId,
    'select * from tenant.personal_users where tenant_id = $1::uuid order by user_id',
    [tenantId],
  );

/** Noted as gone so long ago that the next run would forget them. */
const NOTED = { goneSince: daysAgo(31), sweptAt: daysAgo(1) };

// ---- the auth phase of a tenant restore ----

/** What the auth phase reads of its run; the members are those of the restore point. */
function restoreContext(
  tenantId: string,
  members: readonly { id: string; role: string }[],
  given: { previewId: string | null; options: JsonObject },
): PhaseContext {
  const ctx = {
    run: {
      ...{ id: newId(), tenantId, at: new Date(), report: {}, phaseCursor: {}, ...given },
      sourceRef: {
        accessPoint: {
          members: members.map(({ id, role }) => ({
            ...{ id: newId(), userId: id, role, createdAt: NOW.toISOString() },
          })),
          invitations: [],
          excluded: [],
        },
      },
    },
    now: () => new Date(),
    saveCursor: async () => {},
  };
  return ctx as unknown as PhaseContext;
}

/** The finished preview of a restore that showed that `userId` gets their membership back. */
async function previewGiving(tenantId: string, userId: string): Promise<string> {
  const id = newId();
  await authDb('admin').query(
    `insert into platform.tenant_restore_runs
       (id, tenant_id, at, dry_run, reason, requested_by, via, state, report)
     values ($1::uuid, $2::uuid, now(), true, 'return tests', $3::uuid, 'api', 'done', $4::jsonb)`,
    [id, tenantId, newId(), { access: { giveBack: [`member:${userId}:member`] } }],
  );
  return id;
}

// ---- the ways in ----

interface Place {
  tenantId: string;
  host: string;
  owner: { id: string; email: string };
}
async function place(): Promise<Place> {
  const email = `${unique('owner')}@example.test`;
  const { tenantId, host, users } = await seedTenant({
    subdomain: unique('return'),
    plan: 'standard',
    users: [email],
  });
  return { tenantId, host, owner: { id: users[email] as string, email } };
}

/** The tenant in the form the helpers of sweep-support.ts take it. */
const tenantOf = (tenantId: string): SweepTenant => ({
  tenantId,
  db: getTenantDb(tenantId),
  member: '',
});

/** Each way somebody becomes a member, through the code the product goes through. */
const WAYS: Record<string, (p: Place, who: { id: string; email: string }) => Promise<unknown>> = {
  'an invitation accepted': async ({ tenantId, host, owner }, { email }) => {
    const headers = new Headers({ cookie: await signIn(host, owner.email) });
    const invitation = await inviteMember(headers, tenantId, email, [], auth);
    const cookie = await signIn(host, email);
    const body = { invitationId: invitation.id };
    const res = await router.fetch(post(host, '/organization/accept-invitation', body, cookie));
    expect(res.status).toBe(200);
  },
  'single sign-on': async ({ tenantId }, { id }) => {
    const connection = await saveSsoConnection(
      getTenantDb(tenantId),
      setup,
      {
        ...{ protocol: 'saml', name: 'Acme SAML', status: 'active' },
        saml: {
          entityId: `urn:${unique('idp')}`,
          ssoUrl: 'https://idp.test/saml',
          certificates: [samlTestCredentials().certificate],
        },
      },
      (ids) => [...ids],
    );
    expect(await ensureMembership(tenantId, id, connection)).toEqual({ added: true });
  },
  'the directory feed': ({ tenantId }, { id }) => provisionUser(tenantId, id, setup),
  'added by the server': ({ tenantId }, { id }) => addOrganizationMember(tenantId, id),
  'put back by a restore': async ({ tenantId, owner }, { id }) => {
    const members = [
      { id: owner.id, role: 'owner' },
      { id, role: 'member' },
    ];
    const previewId = await previewGiving(tenantId, id);
    const options = { restoreRemovedAccess: true };
    await authPhase(restoreContext(tenantId, members, { previewId, options }));
  },
};

describe('back, and gone again', () => {
  it('return 1: noted as gone, back, arranges nothing, removed again before any run: the 30 days begin anew', async () => {
    const t = await sweepTenant();
    const { id } = await somebody();
    const who = personalUser(t.tenantId, id);
    await addOrganizationMember(t.tenantId, id);
    await ownChange(t.db, id, (tx) =>
      writeLayout(tx, who, NAVIGATION, { root: { order: ['a'], hidden: [] } }),
    );
    /** What a run `days` after the first leaves. */
    const run = async (days: number) => {
      const now = after(days);
      expect((await runSweep(t, { parts: [layoutPart], now })).outcome).toBe('done');
      const rows = await t.db.read((tx) => readLayouts(tx, who));
      return { goneSince: (await stateOf(t))[id]?.goneSince, layouts: rows.length };
    };
    const noted = (days: number) => after(days).toISOString();

    await removeOrganizationMember(t.tenantId, id);
    expect(await run(0)).toEqual({ goneSince: noted(0), layouts: 1 });
    await addOrganizationMember(t.tenantId, id);
    await removeOrganizationMember(t.tenantId, id);
    expect(await run(31)).toEqual({ goneSince: noted(31), layouts: 1 });
    expect(await run(60)).toEqual({ goneSince: noted(31), layouts: 1 });
    expect(await run(61)).toEqual({ goneSince: undefined, layouts: 0 });
  });

  it('return 2: every way in takes the note off, and changes nothing else of the row', async () => {
    const seen: Record<string, unknown> = {};
    const wanted: Record<string, unknown> = {};
    const look = async (way: string, tenantId: string, id: string, before: unknown[]) => {
      seen[way] = [await isMember(tenantId, id), await wholeRows(tenantId)];
      wanted[way] = [true, before.map((row) => ({ ...(row as object), gone_since: null }))];
    };
    for (const [way, join] of Object.entries(WAYS)) {
      const p = await place();
      const who = await somebody();
      await seedUsers(tenantOf(p.tenantId), [who.id], NOTED);
      const before = await wholeRows(p.tenantId);
      expect(before).toMatchObject([{ gone_since: NOTED.goneSince }]);
      await join(p, who);
      await look(way, p.tenantId, who.id, before);
    }
    // The first member of a workspace that is being made.
    const { tenantId } = await createTestTenant();
    const founder = await somebody();
    await seedUsers(tenantOf(tenantId), [founder.id], NOTED);
    const before = await wholeRows(tenantId);
    await provisionOrganization(tenantId, 'Return', founder.id);
    await look('a new workspace', tenantId, founder.id, before);
    expect(seen).toEqual(wanted);
  }, 60_000);

  it("return 3: somebody without a row gets none, and another user's and another tenant's row stay", async () => {
    const other = await place();
    for (const [way, join] of Object.entries(WAYS)) {
      const p = await place();
      const [who, colleague, without] = [await somebody(), await somebody(), await somebody()];
      await seedUsers(tenantOf(p.tenantId), [who.id, colleague.id], NOTED);
      await seedUsers(tenantOf(other.tenantId), [who.id], NOTED);
      const colleagues = async () =>
        (await wholeRows(p.tenantId)).filter((row) => row.user_id !== who.id);
      const before = [await colleagues(), await wholeRows(other.tenantId)];
      await join(p, who);
      await join(p, without);
      expect(await isMember(p.tenantId, without.id), way).toBe(true);
      // `colleagues` would hold a row of `without` too.
      expect([await colleagues(), await wholeRows(other.tenantId)], way).toEqual(before);
    }
    // The statement names the tenant itself and does not lean on row-level security alone: asked for
    // one tenant where the database shows another, it touches nothing.
    const user = (await wholeRows(other.tenantId))[0]?.user_id as string;
    const before = await wholeRows(other.tenantId);
    const askedFor = (tenantId: string) =>
      ownChange(getTenantDb(other.tenantId), user, (tx) => {
        const query: TenantWriteTx['query'] = (text, params) => tx.query(text, params);
        return countLeavingAnew({ tenantId, query } as TenantWriteTx, user);
      });
    expect(await askedFor(newId())).toBe(false);
    expect(await wholeRows(other.tenantId)).toEqual(before);
    expect(await askedFor(other.tenantId)).toBe(true);
  }, 60_000);
});

describe('beside a joining', () => {
  it('a restore that takes somebody out again counts them anew too', async () => {
    const p = await place();
    const who = await somebody();
    await addOrganizationMember(p.tenantId, who.id);
    // The row is the restore point's: they had left then, and came back after it.
    await seedUsers(tenantOf(p.tenantId), [who.id], NOTED);
    const [before] = await wholeRows(p.tenantId);
    const members = [{ id: p.owner.id, role: 'owner' }];
    await authPhase(restoreContext(p.tenantId, members, { previewId: null, options: {} }));
    expect(await isMember(p.tenantId, who.id)).toBe(false);
    expect(await wholeRows(p.tenantId)).toEqual([{ ...before, gone_since: null }]);
  });

  it('a forgetting under way is waited for, the joining succeeds, and no row comes of it', async () => {
    const p = await place();
    const who = await somebody();
    await seedUsers(tenantOf(p.tenantId), [who.id], NOTED);
    let joined = false;
    let joining: Promise<void> = Promise.resolve();
    await withConn('migrator', 'tenant', async (c) => {
      // What the last transaction of `forgetPersonal` does: the lock of the row, then its deletion.
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [p.tenantId]);
      const mine = 'tenant_id = $1::uuid and user_id = $2::uuid';
      const params = [p.tenantId, who.id];
      await c.query(`select 1 from tenant.personal_users where ${mine} for update`, params);
      joining = addOrganizationMember(p.tenantId, who.id).then(() => {
        joined = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(joined).toBe(false);
      await c.query(`delete from tenant.personal_users where ${mine}`, params);
      await c.query('commit');
    });
    await joining;
    expect(await isMember(p.tenantId, who.id)).toBe(true);
    expect(await wholeRows(p.tenantId)).toEqual([]);
  });
});
