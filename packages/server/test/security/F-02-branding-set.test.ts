// F-02 (docs/security/findings.json): only staff code (erp_admin) sets a tenant's branding.
// The client database role is refused with SQLSTATE 42501, and the tenant's branding stays as it
// was; the admin role still sets it (the seed does, for acme's logo).
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';

const tenants: string[] = [];
const brandingOf = async (tenantId: string): Promise<unknown> =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query('select branding from platform.tenants where id = $1::uuid', [tenantId]),
    )
  )[0]?.branding;

afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
});

describe('F-02: branding_set is staff only', () => {
  it('as erp_client the call fails with 42501 and the branding does not change', async () => {
    const t = await createTestTenant({});
    tenants.push(t.tenantId);
    const before = await brandingOf(t.tenantId);
    const attempt = platformApi('client').branding_set(t.tenantId, {
      logoFileId: newId(),
      colors: { primary: '#ff0000' },
    });
    await expect(attempt).rejects.toMatchObject({ code: '42501' });
    expect(await brandingOf(t.tenantId)).toEqual(before);
  });

  it('as erp_admin it still sets the branding', async () => {
    const t = await createTestTenant({});
    tenants.push(t.tenantId);
    const branding = { logoFileId: newId(), colors: { primary: '#00ff00' } };
    await platformApi('admin').branding_set(t.tenantId, branding);
    expect(await brandingOf(t.tenantId)).toEqual(branding);
  });
});
