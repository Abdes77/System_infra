// The payment events of a workspace that another region serves (docs/design/part-31.md 2.18): Stripe
// sends them to the control plane, which reaches that region's database only to provision. The rows of
// the subscription are on the platform, so they are kept as ever; the audit row of a cancelled second
// subscription cannot be written there, and that keeps neither the cancellation nor the event from
// being done. The databases are `twoRegions()`'s, Stripe is the stand-in.
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';

const { platformApi } = await import('@erp/db');
const { closeConnections } = await import('@erp/db/testing');
const { signupProvisionState } = await import('../../src/provision.ts');
const { deployWithMockHosting } = await import('../regions/support.ts');
const { ensureCrmTemplate } = await import('../signup/support.ts');
const once = await import('./once-support.ts');
const { ensureStandardPlan, recorded, startSignup } = await import('./support.ts');

let regions: TwoRegions;
let rig: Awaited<ReturnType<typeof once.onceRig>>;

beforeAll(async () => {
  regions = await twoRegions();
  deployWithMockHosting(regions, 'eu');
  await ensureStandardPlan();
  await ensureCrmTemplate();
  rig = await once.onceRig();
}, SCRATCH_TIMEOUT_MS);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await rig?.close();
  await closeConnections();
  vi.unstubAllEnvs();
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

it('a signup for na paid twice: one workspace there, the second subscription is cancelled, and the event is done', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const signup = await startSignup(1);
  await platformApi().signup_set_region(signup.id, 'na');
  const pages = [await once.straySession(rig, signup), await once.straySession(rig, signup)];
  const [kept, second] = [
    await once.paySession(rig, pages[0] as string),
    await once.paySession(rig, pages[1] as string),
  ];
  const first = await once.sessionEvent(rig, pages[0] as string);
  expect(await rig.post(first)).toBe(200);
  const made = await platformApi().signup_get(signup.id);
  const tenantId = made?.tenantId as string;
  const [tenant] = await regions.sql(
    'platform',
    'select region, database_id from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  expect(tenant).toEqual({ region: 'na', database_id: 'na1' });
  // As the alert of a payment without a workspace asks it (`tellUnprovisioned`).
  expect(await signupProvisionState(signup)).toBeNull();
  expect(made && (await signupProvisionState(made))).toBe('done');
  expect(await once.currentOf(tenantId)).toEqual([kept]);

  const again = await once.sessionEvent(rig, pages[1] as string);
  expect(await rig.post(again)).toBe(200);
  expect(await recorded(again.id)).toBe(true);
  expect(once.subscriptionAt(rig, second).status).toBe('canceled');
  expect(once.subscriptionAt(rig, kept).status).toBe('active');
  expect(await once.currentOf(tenantId)).toEqual([kept]);
  expect(await once.tracesOf(tenantId)).toMatchObject([{ params: { state: 'cancelled' } }]);
  const lines = warn.mock.calls.map((call) => String(call[0]));
  const line = lines.find((one) => one.startsWith('billing: no audit row in another region'));
  expect(line).toContain(second);
});
