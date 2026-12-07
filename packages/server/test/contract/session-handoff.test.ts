// Frozen contract test: docs/contracts/tenancy.md §6 (R29, R31). A hand-off redeemed on a tenant
// host gives a session that carries that tenant; the token works once and on that host only.
import { beforeAll, describe, expect, it } from 'vitest';
import type { SeededTenant, TestApp, TestSession } from '../../src/testing.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { cookieOf, sessionTenants, unique } from './support.ts';

const REDEEM = /https:\/\/[^"\\]+\/api\/handoff\/redeem\?token=[^"\\]+/;

describe('a session issued by a hand-off', () => {
  const email = `${unique('multi')}@example.test`;
  let a: SeededTenant;
  let b: SeededTenant;
  let app: TestApp;
  let onApp: TestSession;
  beforeAll(async () => {
    a = await seedTenant({ subdomain: unique('a'), plan: 'standard', users: [email] });
    b = await seedTenant({ subdomain: unique('b'), plan: 'standard', users: [email] });
    app = testApp();
    onApp = await signInAs(email, `app.${a.host.slice(a.subdomain.length + 1)}`);
  });
  // tenants.handoff on the shared host answers with the redeem URL on the tenant's host.
  async function handoff(tenantId: string): Promise<URL> {
    const res = await app.as(onApp, onApp.host).call('tenants.handoff', { tenantId });
    expect(res.status).toBe(200);
    return new URL(JSON.stringify(res.data).match(REDEEM)?.[0] ?? 'https://no-redeem-url.invalid');
  }
  const redeem = (url: URL, host: string) => app.as(null, host).get(url.pathname + url.search);
  const meGet = async (cookie: string, host: string) =>
    (await app.as({ cookie }, host).call('me.get')).status;

  it('redeemed on its tenant host: a session that carries that tenant; a second use is refused (§6.1, §6.3, R29)', async () => {
    const url = await handoff(a.tenantId);
    expect(url.host + url.pathname).toBe(`${a.host}/api/handoff/redeem`);
    const res = await redeem(url, a.host);
    expect(Math.floor(res.status / 100)).toBe(3);
    const location = new URL(res.headers.get('location') ?? 'x:', `https://${a.host}`);
    expect(location.href).toBe(`https://${a.host}/`);
    expect(await sessionTenants(onApp.userId)).toEqual(['', a.tenantId]);
    expect(await meGet(cookieOf(res), a.host)).toBe(200);
    expect(await meGet(cookieOf(res), b.host)).toBe(401);

    const again = await redeem(url, a.host);
    expect([Math.floor(again.status / 100), cookieOf(again)]).toEqual([4, '']);
    expect(await sessionTenants(onApp.userId)).toEqual(['', a.tenantId]);
  });

  it("redeemed on another tenant's host: refused, and no session is issued (§6.3, R29, R31)", async () => {
    const before = await sessionTenants(onApp.userId);
    const res = await redeem(await handoff(a.tenantId), b.host);
    expect([Math.floor(res.status / 100), cookieOf(res)]).toEqual([4, '']);
    expect(await sessionTenants(onApp.userId)).toEqual(before);
  });
});
