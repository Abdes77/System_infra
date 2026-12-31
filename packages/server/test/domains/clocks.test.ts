// The failing and expiry state of a custom domain (T01AS13): `failingSince` of an active domain
// and `expiresAt` (request + 7 days) of a pending one, in `domains.list`, `request` and `verify`.
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setMockDomains } from '../../src/adapters/hosting.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  setMockDomains({});
});

interface DomainOut {
  hostname: string;
  status: 'pending' | 'active';
  failingSince: string | null;
  expiresAt: string | null;
}

const app = testApp();
let w: Workspace;
const DAY = 24 * 60 * 60 * 1000;

const call = <T>(procedure: string, input?: unknown) =>
  answer<T>(app.as(w.members.admin.session, w.host).call(procedure, input));

beforeAll(async () => {
  w = await crmWorkspace();
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'domains.custom',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"domains.custom": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"domains.custom": true}'::jsonb`,
      [w.tenantId],
    );
  });
}, 180_000);
beforeEach(() => setMockDomains({}));

describe('domain clocks', () => {
  it('gives a pending domain its expiry 7 days after the request and no failing time', async () => {
    const hostname = `${unique('exp')}.example.test`;
    const made = (await call<DomainOut>('domains.request', { hostname })).data;
    expect(made.failingSince).toBeNull();
    const expires = Date.parse(made.expiresAt as string);
    expect(Math.abs(expires - (Date.now() + 7 * DAY))).toBeLessThan(60_000);
    const listed = (await call<{ domains: DomainOut[] }>('domains.list')).data.domains.find(
      (d) => d.hostname === hostname,
    );
    expect(listed?.expiresAt).toBe(made.expiresAt);
  });

  it('gives an active domain its failing time and no expiry', async () => {
    const hostname = `${unique('fail')}.example.test`;
    await call('domains.request', { hostname });
    setMockDomains({ [hostname]: { verified: true } });
    expect((await call<DomainOut>('domains.verify', { hostname })).data).toMatchObject({
      status: 'active',
      failingSince: null,
      expiresAt: null,
    });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_domains set failing_since = now() - interval '5 hours'
          where hostname = $1`,
        [hostname],
      ),
    );
    const listed = (await call<{ domains: DomainOut[] }>('domains.list')).data.domains.find(
      (d) => d.hostname === hostname,
    );
    expect(listed?.expiresAt).toBeNull();
    expect(
      Math.abs(Date.parse(listed?.failingSince as string) - (Date.now() - 5 * 3600_000)),
    ).toBeLessThan(60_000);
  });
});
