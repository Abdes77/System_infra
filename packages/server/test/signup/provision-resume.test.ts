// A run that fails after the organization exists is completed by the next run.

import { getPublished } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { getUserRoleIds } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { provision } from '../../src/provision.ts';
import {
  ensureCrmTemplate,
  ensureStandardPlan,
  funnelOf,
  leftoversOf,
  signupOf,
  startSignup,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const failures = vi.hoisted(() => ({ commitVersion: 0 }));

vi.mock('@erp/config/server', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/config/server')>();
  return {
    ...original,
    commitVersion: async (...args: Parameters<typeof original.commitVersion>) => {
      if (failures.commitVersion > 0) {
        failures.commitVersion -= 1;
        throw new Error('the database went away');
      }
      return original.commitVersion(...args);
    },
  };
});

beforeAll(async () => {
  await ensureStandardPlan();
  await ensureCrmTemplate();
});

describe('provision after an error', () => {
  it('completes the same tenant on the next run', async () => {
    const signup = await startSignup();
    failures.commitVersion = 1;
    await expect(provision(signup.id)).rejects.toThrow('the database went away');

    // The tenant and its organization exist, the configuration and the role do not.
    const half = await signupOf(signup.id);
    const tenantId = half?.tenantId as string;
    expect(tenantId).toBeTruthy();
    expect(await leftoversOf(tenantId)).toMatchObject({ tenants: 1, organizations: 1, members: 1 });
    const db = getTenantDb(tenantId);
    expect(await getPublished(db)).toBeNull();
    expect(await funnelOf(signup.id)).toEqual({});

    const done = await provision(signup.id);
    expect(done.tenantId).toBe(tenantId);
    expect(await leftoversOf(tenantId)).toEqual({
      tenants: 1,
      domains: 1,
      organizations: 1,
      members: 1,
    });
    expect((await getPublished(db))?.version).toBe(1);
    expect(await getUserRoleIds(db, signup.userId as string)).toHaveLength(1);
    expect(await funnelOf(signup.id)).toEqual({ payment_completed: tenantId });
  });
});
