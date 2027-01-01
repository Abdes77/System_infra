// The workspace `nordic` of the browser suite: exactly its seven keys by override, each a key the
// platform knows, and a second seeding changes nothing.
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../../packages/config/src/features.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import { createTestTenant, purgeTenant, withConn } from '../../packages/db/src/testing.ts';
import { connectSeed } from './connect.mjs';
import { NORDIC_FEATURES, overrideNordicFeatures } from './index.mjs';

const overridesOf = (tenantId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('select features from platform.tenant_overrides where tenant_id = $1::uuid', [
      tenantId,
    ]),
  );

describe('seed nordic', () => {
  it('has exactly these keys by override, also after a second write', async () => {
    const wanted = {
      'org.units': true,
      'access.rules': true,
      'access.tags': true,
      'access.explain': true,
      'signin.network': true,
      'audit.log': true,
      'builder.role_preview': true,
    };
    const known = new Set(FEATURES.map((f) => f.key));
    expect(NORDIC_FEATURES.filter((key) => !known.has(key))).toEqual([]);

    const tenant = await createTestTenant();
    const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
    try {
      await overrideNordicFeatures(sql, tenant.tenantId);
      expect(await overridesOf(tenant.tenantId)).toEqual([{ features: wanted }]);
      await overrideNordicFeatures(sql, tenant.tenantId);
      expect(await overridesOf(tenant.tenantId)).toEqual([{ features: wanted }]);
    } finally {
      await sql.end({ timeout: 5 });
      await purgeTenant(tenant.tenantId);
    }
  });
});
