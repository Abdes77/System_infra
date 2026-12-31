// Provisioning gives the new tenant its one default legal entity (docs/design/part-14.md D5 and
// 4.2 "Provisioning"): code MAIN, base currency USD, named after the company of the signup. A
// second run of provisioning finds it and writes nothing.
import { getTenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { listEntities } from '@erp/records/entities';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { provision } from '../../src/provision.ts';
import { entityAuditOf } from '../online/support.ts';
import { ensureCrmTemplate, ensureStandardPlan, startSignup } from '../signup/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

beforeAll(async () => {
  await ensureStandardPlan();
  await ensureCrmTemplate();
});

describe('provisioning and the default entity', () => {
  it('makes one default MAIN entity named after the company, once', async () => {
    const signup = await startSignup();
    const { tenantId } = await provision(signup.id);

    const entities = await listEntities(getTenantDb(tenantId));
    expect(entities).toEqual([
      expect.objectContaining({
        code: 'MAIN',
        name: signup.companyName,
        baseCurrency: 'USD',
        isDefault: true,
        version: 1,
      }),
    ]);
    const audit = await entityAuditOf(tenantId);
    expect(audit).toEqual([
      {
        tenant_id: tenantId,
        action: 'money.entity.create',
        object_id: entities[0]?.id,
        request_id: `provision:${signup.id}`,
      },
    ]);

    const again = await provision(signup.id);
    expect(again.tenantId).toBe(tenantId);
    expect(await listEntities(getTenantDb(tenantId))).toEqual(entities);
    expect(await entityAuditOf(tenantId)).toEqual(audit);
  }, 60_000);
});
