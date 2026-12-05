// Frozen contract test: docs/contracts/tenancy.md §6 (R29, R31). The session row carries the
// tenant it was issued for, and a session is refused on any host with another tenant.
import { beforeAll, describe, expect, it } from 'vitest';
import { type SeededTenant, seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { sessionTenants, unique } from './support.ts';

describe('a session issued by sign-in', () => {
  // One user who is a member of both tenants.
  const email = `${unique('multi')}@example.test`;
  let a: SeededTenant;
  let b: SeededTenant;
  let appHost = '';
  beforeAll(async () => {
    a = await seedTenant({ subdomain: unique('a'), plan: 'standard', users: [email] });
    b = await seedTenant({ subdomain: unique('b'), plan: 'standard', users: [email] });
    appHost = `app.${a.host.slice(a.subdomain.length + 1)}`;
  });
  const meGet = async (session: { cookie: string } | null, host: string) =>
    (await testApp().as(session, host).call('me.get')).status;

  it('holds the tenant of the host it was issued on, and none on app.<domain> (§6.1, R29)', async () => {
    expect(b.users[email]).toBe(a.users[email]);
    const { userId } = await signInAs(email, a.host);
    expect(userId).toBe(a.users[email]);
    expect(await sessionTenants(userId)).toEqual([a.tenantId]);
    await signInAs(email, appHost);
    expect(await sessionTenants(userId)).toEqual(['', a.tenantId]);
  });

  it.each([
    ['its own tenant host', () => a.host, () => a.host, 200],
    ["another tenant's host, although the user is a member there", () => a.host, () => b.host, 401],
    ['a tenant host when it was issued on app.<domain>', () => appHost, () => a.host, 401],
  ])(
    'is accepted or refused by its tenant: on %s (§6.2, R29, R31)',
    async (_n, from, on, status) => {
      expect(await meGet(await signInAs(email, from()), on())).toBe(status);
    },
  );

  it('is required: without a cookie the answer is 401 (§6.2)', async () => {
    expect(await meGet(null, a.host)).toBe(401);
  });
});
