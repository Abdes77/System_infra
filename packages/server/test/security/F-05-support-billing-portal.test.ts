// F-05 (docs/security/findings.json): changes made in the Stripe billing portal never reach the
// audit, so a support session (R22: every change audited with both identities) cannot open it,
// even as the tenant's billing user; that user signed in by themselves still can.
import { createHash, randomBytes } from 'node:crypto';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSupportSession } from '../../src/auth/index.ts';
import { createCheckout } from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  type BillingRig,
  billingRig,
  DOMAIN,
  ensureStandardPlan,
  startSignup,
} from '../billing/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
let tenantId = '';
let host = '';
let ownerEmail = '';
let ownerId = '';

/**
 * A support hand-off of a staff member for `userId` on the tenant, redeemed just now, as the staff
 * API's `support.start` and the redeem route leave it: a support session must name one (migration
 * 0122, T01AS23). Returns the hand-off id and the staff id.
 */
async function redeemedSupportHandoff(userId: string): Promise<{ id: string; staffId: string }> {
  const handoff = { id: newId(), staffId: newId() };
  const hash = createHash('sha256').update(randomBytes(32).toString('hex')).digest('hex');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
       values ($1::uuid, $2, 'support', $3::uuid, $4::uuid, $5::uuid, now() + interval '1 minute', now())`,
      [handoff.id, hash, userId, tenantId, handoff.staffId],
    ),
  );
  return handoff;
}

beforeAll(async () => {
  rig = await billingRig();
  // The shared client of the process (used by `billing.portal`) talks to this stand-in.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  const signup = await startSignup(2);
  const checkout = await createCheckout(
    {
      signupId: signup.id,
      seats: 2,
      successUrl: 'https://app.erp.test/done',
      cancelUrl: 'https://app.erp.test/cancel',
    },
    { stripe: rig.stripe },
  );
  await fetch(`${rig.mock.url}/checkout/${checkout.id}/pay`, {
    method: 'POST',
    redirect: 'manual',
  });
  tenantId = (await platformApi().signup_get(signup.id))?.tenantId as string;
  host = `${signup.subdomain}.${DOMAIN}`;
  ownerEmail = signup.email;
  ownerId = signup.userId as string;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

describe('F-05: billing.portal in a support session', () => {
  it('F-05: a support session of the billing user answers 403 and Stripe gets no portal-session request', async () => {
    expect(tenantId).not.toBe('');
    const handoff = await redeemedSupportHandoff(ownerId);
    const support = await createSupportSession(ownerId, tenantId, handoff.id, handoff.staffId);
    const cookie = support.setCookie.split(';')[0] as string;
    const portalsBefore = rig.mock.state.portals.size;
    const res = await testApp().as({ cookie }, host).call('billing.portal');
    expect(res.status).toBe(403);
    expect(rig.mock.state.portals.size).toBe(portalsBefore);
    // The same session is a working session of the billing user otherwise.
    const status = await testApp().as({ cookie }, host).call('billing.status');
    expect(status.status).toBe(200);
    expect((status.data as { billingUser: boolean }).billingUser).toBe(true);
  });

  it('F-05: the billing user signed in by themselves gets the portal URL', async () => {
    const owner = await signInAs(ownerEmail, host);
    const portalsBefore = rig.mock.state.portals.size;
    const res = await testApp().as(owner, host).call('billing.portal');
    expect(res.status).toBe(200);
    expect((res.data as { url: string }).url.startsWith(`${rig.mock.publicUrl}/portal/`)).toBe(
      true,
    );
    expect(rig.mock.state.portals.size).toBe(portalsBefore + 1);
  });
});
