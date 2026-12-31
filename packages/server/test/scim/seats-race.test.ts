// The directory at one moment: creates of different people take the one free seat once, open
// invitations counted (review R2, finding R2-6). Meant for packages/server/test/scim/.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createScimToken } from '../../src/scim/tokens.ts';
import { seedTenant, type TestApp, testApp } from '../../src/testing.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { sql, verifyDomain } from '../sso/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const USER = 'urn:ietf:params:scim:schemas:core:2.0:User';
const setup = { userId: null, staffId: null, requestId: 'scim-seats-race-test' };

let app: TestApp;
let a: { tenantId: string; host: string; domain: string; token: string };

beforeAll(async () => {
  app = testApp();
  const plan = await seedPlan(['core', 'signin.scim']);
  const { tenantId, host } = await seedTenant({
    subdomain: unique('seatrace'),
    plan,
    users: [`${unique('owner')}@example.test`],
  });
  const domain = `${unique('d')}.example`;
  await verifyDomain({ tenantId, host }, domain);
  const token = await createScimToken(getTenantDb(tenantId), setup, 'directory');
  a = { tenantId, host, domain, token: token.token };
}, 120_000);

const create = () =>
  app.fetch(
    new Request(`https://${a.host}/api/scim/v2/Users`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${a.token}`,
        'content-type': 'application/scim+json',
      },
      body: JSON.stringify({
        schemas: [USER],
        userName: `${unique('u')}@${a.domain}`,
        active: true,
      }),
    }),
  );

describe('directory creates at one moment', () => {
  it('take the one free seat once, open invitations counted', async () => {
    const [owner] = await sql(
      'select user_id::text as id from auth.member where organization_id = $1::uuid limit 1',
      [a.tenantId],
    );
    await sql(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
      [newId(), a.tenantId, `${unique('inv')}@example.test`, owner?.id],
    );
    const used = async () => {
      const [row] = await sql(
        `select (select count(*) from auth.member where organization_id = $1::uuid)::int
              + (select count(*) from auth.invitation
                  where organization_id = $1::uuid and status = 'pending' and expires_at > now())::int as n`,
        [a.tenantId],
      );
      return Number(row?.n);
    };
    const limit = (await used()) + 1;
    const seats = (limits: object) =>
      sql(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::text::jsonb)
         on conflict (tenant_id) do update set limits = excluded.limits`,
        [a.tenantId, JSON.stringify(limits)],
      );
    await seats({ seats: limit });
    try {
      const answers = await Promise.all(Array.from({ length: 4 }, () => create()));
      const statuses = answers.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 403, 403, 403]);
      expect(await used()).toBe(limit);
    } finally {
      await seats({});
    }
  }, 60_000);
});
