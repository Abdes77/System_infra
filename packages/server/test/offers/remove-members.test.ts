// `members.remove` and `members.revokeInvitation` also work in a read-only and in a shut workspace
// (TOF1S09b): a company with more people than its next offer allows makes room first, then goes on. Their
// own rules stay as they are: the right `manageMembers`, never oneself, never the last administrator.

import { contract } from '@erp/api-contract';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { lockExemptFeaturesOf } from '../../src/billing/index.ts';
import { type BillingRig, billingRig } from '../billing/support.ts';
import { ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import {
  as,
  audited,
  companyBefore,
  issueOf,
  offer,
  planOf,
  putOnOffer,
  sql,
} from './next-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const TIMEOUT = 120_000;
let rig: BillingRig;
let ws: Workspace;
let present = '';
let next = '';

type Stage = 'running' | 'read-only' | 'shut' | 'closed';
/** The workspace in this stage: read-only after its offer, shut by a debt, or closed. */
async function stage(now: Stage): Promise<void> {
  await putOnOffer(ws.tenantId, ws.members.admin.userId, present, now === 'running' ? 10 : -1);
  if (now === 'shut') {
    await sql(
      `update platform.tenant_billing set past_due_since = now() - interval '60 days', trial_ends_at = null
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    );
  }
  await sql(
    `update platform.tenants
        set status = case when $2 then 'closed' else 'active' end,
            closed_at = case when $2 then now() end
      where id = $1::uuid`,
    [ws.tenantId, now === 'closed'],
  );
}
/** The one open invitation of the workspace, new. */
async function invited(): Promise<string> {
  await sql('delete from auth.invitation where organization_id = $1::uuid', [ws.tenantId]);
  const res = await as(ws).call('members.invite', {
    email: `${unique('room')}@example.test`,
    roleIds: [ROLE_IDS.viewer],
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { id: string }).id;
}
const remove = (userId: string, by = as(ws)) => by.call('members.remove', { userId });
const revoke = (invitationId: string, by = as(ws)) =>
  by.call('members.revokeInvitation', { invitationId });
const isHere = async (userId: string) =>
  (
    await sql('select 1 from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      ws.tenantId,
      userId,
    ])
  ).length > 0;

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  next = await offer({ planKey: await planOf(['core'], { seats: 30 }), days: null, seats: 3 });
  present = await offer({
    planKey: await planOf(['core', 'billing.offers'], { seats: 40 }),
    days: 14,
    next,
  });
  ws = await companyBefore(present, 10);
}, TIMEOUT);
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
  await closeConnections();
  vi.resetModules();
}, 60_000);

describe('making room', () => {
  it(
    'is refused without the right, for oneself and for the last administrator, in every stage',
    async () => {
      await stage('running');
      const open = await invited();
      for (const now of ['read-only', 'shut'] as const) {
        await stage(now);
        const { admin, sales, viewer } = ws.members;
        expect((await remove(viewer.userId, as(ws, 'sales'))).status, now).toBe(403);
        expect((await revoke(open, as(ws, 'sales'))).status, now).toBe(403);
        expect(issueOf(await remove(admin.userId)), now).toMatchObject({ code: 'self' });
        expect(await isHere(viewer.userId)).toBe(true);
        expect(await isHere(sales.userId)).toBe(true);
      }
      // The sole administrator asked about by another who may manage members is `last_admin`'s own test
      // (../procedures/members-delegation.test.ts); the rule is under the lock and knows no stage.
    },
    TIMEOUT,
  );

  it(
    'inviting and giving roles stay closed',
    async () => {
      for (const [now, code] of [
        ['read-only', 'TENANT_READ_ONLY'],
        ['shut', 'TENANT_LOCKED'],
      ] as const) {
        await stage(now);
        const { viewer } = ws.members;
        for (const res of [
          await as(ws).call('members.invite', { email: 'no@example.test', roleIds: [] }),
          await as(ws).call('members.setRoles', { userId: viewer.userId, roleIds: [] }),
        ]) {
          expect(res.status, now).toBe(402);
          expect((res.data as { code: string }).code, now).toBe(code);
        }
      }
    },
    TIMEOUT,
  );

  it(
    'in a shut workspace: both work and are recorded; going on is refused and changes nothing',
    async () => {
      await stage('running');
      const open = await invited();
      await stage('shut');
      expect((await revoke(open)).status).toBe(200);
      expect((await remove(ws.members.limited.userId)).status).toBe(200);
      expect(await isHere(ws.members.limited.userId)).toBe(false);
      expect((await audited(ws.tenantId, 'member.remove')).at(-1)?.detail).toMatchObject({
        userId: ws.members.limited.userId,
      });
      expect((await audited(ws.tenantId, 'invitation.cancel')).length).toBeGreaterThan(0);
      const taken = await as(ws).call('billing.takeOffer', { offerId: next });
      expect(issueOf(taken)).toEqual({ path: 'offerId', code: 'not_open' });
    },
    TIMEOUT,
  );

  it(
    'in a closed workspace nothing is found, as for every other procedure of this kind',
    async () => {
      await stage('closed');
      const like = (await as(ws).call('billing.status')).status;
      expect(like).toBe(404);
      expect((await remove(ws.members.viewer.userId)).status).toBe(like);
      expect((await revoke(ws.members.viewer.userId)).status).toBe(like);
      expect((await as(ws).call('billing.takeOffer', { offerId: next })).status).toBe(like);
      await stage('running');
      expect(await isHere(ws.members.viewer.userId)).toBe(true);
    },
    TIMEOUT,
  );

  it(
    'in a read-only workspace: it then goes on, also when only an open invitation was too many',
    async () => {
      // Four members are left, and the next offer allows three.
      await stage('running');
      const open = await invited();
      await stage('read-only');
      const take = () => as(ws).call('billing.takeOffer', { offerId: next });
      expect(issueOf(await take())).toEqual({ code: 'SEAT_LIMIT', data: { used: 5, limit: 3 } });
      expect((await remove(ws.mover.userId)).status).toBe(200);
      expect(issueOf(await take())).toEqual({ code: 'SEAT_LIMIT', data: { used: 4, limit: 3 } });
      expect((await revoke(open)).status).toBe(200);
      expect((await take()).status).toBe(200);
    },
    TIMEOUT,
  );
});

describe('what a read-only workspace keeps', () => {
  it('is what it kept before, and the feature of `billing.takeOffer`', () => {
    const now = lockExemptFeaturesOf(contract);
    const { takeOffer, ...billing } = contract.billing;
    const { remove: _remove, revokeInvitation: _revoke, ...members } = contract.members;
    expect(takeOffer).toBeDefined();
    const before = lockExemptFeaturesOf({ ...contract, billing, members } as typeof contract);
    expect(now).toEqual([...before, 'billing.offers'].sort());
  });
});
