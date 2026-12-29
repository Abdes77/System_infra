// T12ES12a: the budget of the SCIM server, 600 requests with a valid token a minute per tenant
// (docs/design/part-12.md 2.21; SPEC Q12.60). A slow test: collected only with `ERP_SLOW_TESTS=1`
// (vitest.config.ts). The route's clock stands still, so all requests fall in one minute.
import { getTenantDb } from '@erp/db';
import { expect, it } from 'vitest';
import { scimRouteWith } from '../../src/routes/scim.ts';
import { createScimToken } from '../../src/scim/tokens.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { seedPlan, unique } from '../request-path/support.ts';

it('answers 429 to the 601st valid request of a minute, for that workspace only', async () => {
  let now = 1_000_000 * 60_000 + 15_000;
  const app = testApp({ routes: [scimRouteWith({ now: () => now })] });
  const plan = await seedPlan(['core', 'signin.scim']);
  const actor = { userId: null, staffId: null, requestId: 'scim-budget-test' };
  const workspace = async () => {
    const { tenantId, host } = await seedTenant({
      subdomain: unique('scim'),
      plan,
      users: [`${unique('owner')}@example.test`],
    });
    const { token } = await createScimToken(getTenantDb(tenantId), actor, 'directory');
    return () =>
      app.fetch(
        new Request(`https://${host}/api/scim/v2/ServiceProviderConfig`, {
          headers: { authorization: `Bearer ${token}` },
        }),
      );
  };
  const [a, b] = [await workspace(), await workspace()];
  for (let sent = 0; sent < 600; sent += 20) {
    const answers = await Promise.all(Array.from({ length: 20 }, () => a()));
    expect(new Set(answers.map((r) => r.status))).toEqual(new Set([200]));
  }
  const over = await a();
  expect(over.status).toBe(429);
  expect(over.headers.get('retry-after')).toBe('45');
  expect(over.headers.get('content-type')).toBe('application/scim+json');
  expect(await over.json()).toEqual({
    schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
    status: '429',
    detail: expect.any(String),
  });
  expect((await b()).status).toBe(200);
  now += 45_000;
  expect((await a()).status).toBe(200);
}, 180_000);
