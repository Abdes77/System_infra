// T06CS03: the long random run of the cap on database work (design part-06 2.9), left out of
// `pnpm test` and collected with ERP_SLOW_TESTS=1. Many rounds of commits, throws of `fn`,
// deadlines that pass, waits that time out and nested transactions of two tenants: every outcome is
// one of these, the caps are never passed, and afterwards every in-use count is 0.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestTenant } from '../src/contract.ts';
import { setTenantWorkLimit, tenantWorkInUse } from '../src/index.ts';
import { createTestTenant, purgeTenant } from '../src/testing.ts';
import { randomRun } from './tenant-work.random.ts';

describe('the cap on database work, a long random run', () => {
  let a: TestTenant;
  let b: TestTenant;
  // The deadline of the test environment would win over the run's own (`setTransactionLimitMs`).
  const savedLimit = process.env.TENANT_TX_LIMIT_MS;
  beforeAll(async () => {
    delete process.env.TENANT_TX_LIMIT_MS;
    a = await createTestTenant();
    b = await createTestTenant();
  });
  afterAll(async () => {
    if (savedLimit === undefined) delete process.env.TENANT_TX_LIMIT_MS;
    else process.env.TENANT_TX_LIMIT_MS = savedLimit;
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });

  it('every in-use count is back to 0, the caps held and every kind of outcome occurred', async () => {
    for (const seed of [1, 2, 3]) {
      const run = await randomRun(a, b, { rounds: 25, perRound: 12, seed });
      expect(run.unexpected).toEqual([]);
      expect(run.peak.a).toBeLessThanOrEqual(2);
      expect(run.peak.b).toBeLessThanOrEqual(1);
      expect(tenantWorkInUse(a.tenantId)).toBe(0);
      expect(tenantWorkInUse(b.tenantId)).toBe(0);
      for (const kind of ['ok', 'own', 'timeout', 'busy'] as const) {
        expect(run.outcomes[kind]).toBeGreaterThan(0);
      }
    }
    setTenantWorkLimit(a.tenantId, { max: 4, enforce: false });
    setTenantWorkLimit(b.tenantId, { max: 4, enforce: false });
  }, 180_000);
});
