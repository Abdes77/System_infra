// `connectorTypes.list`: the code registry for staff, no tenant data, no audit row.
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const app = staffApp();

interface Type {
  key: string;
  feature: string;
  nameKey: string;
  hosts: { fixed: string[] } | { fromSetting: string };
  operations: { key: string; labelKey: string }[];
}

describe('connectorTypes.list', () => {
  let owner: StaffTestSession;
  let support: StaffTestSession;
  let tenantId = '';
  const connectionId = newId();
  const host = 'secret-host-of-tenant.example.com';
  const secretName = 'tenant_private_secret_name';

  beforeAll(async () => {
    owner = await signInStaff('owner');
    support = await signInStaff('support');
    const tenant = await createTestTenant();
    tenantId = tenant.tenantId;
    await withConn('migrator', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query(
        `insert into tenant.integration_connections
           (tenant_id, id, key, name, connector, host, secret_names)
         values ($1::uuid, $2::uuid, 'private_key_zz', 'Private name', 'http', $3, $4::text[])`,
        [tenantId, connectionId, host, [secretName]],
      );
      await c.query('commit');
    });
  });
  afterAll(async () => {
    if (tenantId) await purgeTenant(tenantId);
  });

  const auditRows = async (): Promise<number> =>
    (
      await withConn('migrator', 'platform', (c) =>
        c.query(`select 1 from platform.staff_audit where action = 'connectorTypes.list'`),
      )
    ).length;

  for (const role of ['owner', 'support'] as const) {
    it(`lists both connectors with hosts and operations for ${role}`, async () => {
      const before = await auditRows();
      const res = await app.call(
        'connectorTypes.list',
        undefined,
        (role === 'owner' ? owner : support).cookie,
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const { types } = res.data as { types: Type[] };
      const http = types.find((t) => t.key === 'http');
      const slack = types.find((t) => t.key === 'slack');
      expect(http?.hosts).toEqual({ fromSetting: 'baseUrl' });
      expect(http?.feature).toBe('connectors.http');
      expect(http?.operations).toEqual([
        { key: 'request', labelKey: 'connectors:http.operations.request.label' },
      ]);
      expect(slack?.hosts).toEqual({ fixed: ['hooks.slack.com'] });
      expect(slack?.feature).toBe('connectors.slack');
      expect(slack?.operations).toEqual([
        { key: 'post_message', labelKey: 'connectors:slack.operations.post_message.label' },
      ]);
      for (const platform of ['google', 'meta', 'microsoft', 'tiktok', 'linkedin']) {
        const ads = types.find((t) => t.key === `${platform}_ads`);
        expect(ads?.feature).toBe(`advertising.${platform}`);
        expect(ads?.operations).toEqual([]);
        expect(ads?.hosts).toHaveProperty('fixed');
      }
      for (const t of types) expect(t.nameKey).toMatch(/^connectors:/);

      const json = JSON.stringify(res.data);
      for (const hidden of [connectionId, 'private_key_zz', host, secretName, tenantId]) {
        expect(json).not.toContain(hidden);
      }
      expect(await auditRows()).toBe(before);
    });
  }

  it('refuses a request without a session', async () => {
    const res = await app.call('connectorTypes.list', undefined, 'x=y');
    expect(res.status).toBe(401);
  });
});
