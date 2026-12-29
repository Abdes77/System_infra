// `intake.ai` starts off (TIMPAS01A, Q40.60): a plan the test helper `seedTenant` makes does not hold
// it, so a test that forgets to grant the key sees the refusal and not the feature.
import { purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, expect, it } from 'vitest';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';

const tag = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
const plan = `plan${tag}`;
let tenant: SeededTenant | undefined;

afterAll(async () => {
  if (tenant) await purgeTenant(tenant.tenantId);
});

it('a fresh plan of seedTenant has core and not intake.ai', async () => {
  tenant = await seedTenant({
    subdomain: `ik${tag}`,
    plan,
    users: [`owner${tag}@example.test`],
  });
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query<{ feature_key: string }>(
      'select feature_key from platform.plan_features where plan_key = $1',
      [plan],
    ),
  );
  const keys = rows.map((r) => r.feature_key);
  expect(keys).toContain('core');
  expect(keys).not.toContain('intake.ai');
});
