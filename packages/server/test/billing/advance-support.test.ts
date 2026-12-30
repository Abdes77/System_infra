// The narrowed platform of `advance-support.ts` moves no tenant of another file, also one whose
// billing row another transaction is writing when the sweep starts (seen as `billing-stage/
// states.test.ts` finding its tenant closed: the row was skipped, so it was not held).
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  adminTenant,
  daysAgo,
  holdSweep,
  narrowedPlatform,
  setBilling,
  storedOf,
} from './advance-support.ts';

let own: Awaited<ReturnType<typeof adminTenant>>;
let other: Awaited<ReturnType<typeof adminTenant>>;

beforeAll(async () => {
  [own, other] = await Promise.all([adminTenant('basown'), adminTenant('basoth')]);
  await setBilling(other.tenantId, {});
}, 60_000);

let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await holdSweep();
}, 120_000);
afterAll(() => release?.());

it('holds a tenant of another file whose row is being written when the sweep starts', async () => {
  const moved = await withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    // A card-less trial that ended 40 days ago: the sweep would close its tenant.
    await c.query(
      `update platform.tenant_billing set trial_ends_at = $2
        where tenant_id = $1::uuid`,
      [other.tenantId, daysAgo(40)],
    );
    let committed: () => void = () => {};
    const commit = new Promise<void>((done) => {
      committed = done;
    });
    // The other file's write commits after the hold's first look and before the sweep.
    const sweep = narrowedPlatform([own.tenantId], () => commit).billing_advance(200);
    await new Promise((done) => setTimeout(done, 200));
    await c.query('commit');
    committed();
    return sweep;
  });
  expect(await storedOf(other.tenantId)).toEqual({ state: 'active', status: 'active' });
  expect(moved.map((m) => m.tenantId)).not.toContain(other.tenantId);
  await setBilling(other.tenantId, {});
}, 30_000);
