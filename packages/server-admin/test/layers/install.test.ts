// The staff door of installing layers: which rights it asks, and the features it switches on with the
// install, each once per command and with its reason (Q48.807; docs/design/part-48.md D5).
import { authDb, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setInstallSeam } from '../../../server/src/industry/install.ts';
import {
  ALPHA_ADMIN,
  alpha,
  at,
  base,
  beta,
  changesOf,
  FORBIDDEN,
  outcome,
  pins,
  pinsOf,
  publishLayers,
  purgeWorkspaces,
  refusedWith,
  rolesOf,
  versionsOf,
  type Workspace,
  workspace,
} from '../../../server/test/industry/support.ts';
import { staffAuditScope } from '../../src/audit.ts';
import { type StaffInstallInput, staffInstallLayers } from '../../src/config/index.ts';
import type { AdminContext } from '../../src/procedures/base.ts';
import { readOverrides } from '../../src/procedures/overrides.ts';
import { auditRows, ensureFeatures, staffAuditRows } from '../overrides/support.ts';

// The role of the process is module state: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

const FEATURE = 'workflows.core';
const RIGHTS = ['tenants.write', 'config.edit', 'plans.write'];

let w: Workspace;
beforeAll(async () => {
  await publishLayers();
  await ensureFeatures(FEATURE);
});
beforeEach(async () => {
  setDbRole('client');
  w = await workspace();
  // The staff API runs in the role `admin`.
  setDbRole('admin');
});
afterEach(() => setInstallSeam(null));
afterAll(async () => {
  setDbRole('client');
  await purgeWorkspaces();
  vi.resetModules();
});

const staffId = newId();
const contextWith = (permissions: string[]): AdminContext => {
  const requestId = newId();
  const procedure = 'layers.install';
  return {
    ...{ requestId, permissions, staff: { staffId, roleKey: 'installer', secondFactor: true } },
    audit: staffAuditScope({ staffId, procedure, input: { tenantId: w.tenantId }, requestId }),
  };
};
const command = (over: Partial<StaffInstallInput> = {}): StaffInstallInput => ({
  ...{ tenantId: w.tenantId, add: pins(alpha), roles: [], expectedVersion: 1, commandId: newId() },
  ...over,
});
const install = (input: StaffInstallInput, permissions = RIGHTS) =>
  staffInstallLayers(contextWith(permissions), input);
const overrides = [{ feature: FEATURE, reason: 'part of the trial' }];

/** The override of the feature; null: there is none. */
const overrideOf = async (key = FEATURE) =>
  (await readOverrides(w.tenantId))?.features.find((f) => f.key === key)?.override ?? null;
const auditOf = async () =>
  (await staffAuditRows(staffId, `tenant:${w.tenantId}`)).map(({ action, detail }) => ({
    ...{ action, detail: JSON.parse(String(detail)) },
  }));
async function nothingWritten(): Promise<void> {
  expect(await versionsOf(w)).toEqual([1]);
  expect(await changesOf(w)).toEqual([]);
  expect(await overrideOf()).toBeNull();
  expect(await auditOf()).toEqual([]);
}

describe('the staff door', () => {
  it('staff: without `tenants.write` it is refused', async () => {
    expect(await outcome(install(command(), ['config.edit', 'plans.write']))).toEqual(FORBIDDEN);
    await nothingWritten();
    expect(await auditRows(w.tenantId, `action like 'staff_access.%'`)).toEqual([]);
  });

  it('staff: without `config.edit` it is refused', async () => {
    expect(await outcome(install(command(), ['tenants.write', 'plans.write']))).toEqual(FORBIDDEN);
    await nothingWritten();
  });

  it('staff: with both the layers are installed, and the company sees who did it', async () => {
    const answer = await install(command(), ['tenants.write', 'config.edit']);
    expect(answer).toMatchObject({ version: 2, overrides: [] });
    expect(await pinsOf(w)).toEqual(pins(base, alpha));
    expect(await rolesOf(w, 'owner')).toContain(ALPHA_ADMIN);
    expect(await changesOf(w)).toMatchObject([{ state: 'done', by_staff: staffId, by_user: null }]);
    expect(await auditRows(w.tenantId, `action like 'staff_access.%'`)).toMatchObject([
      { action: 'staff_access.config_write', staff_id: staffId },
    ]);
  });
});

describe('overrides', () => {
  it('override: it is given once per command, with its reason', async () => {
    const input = command({ overrides });
    const answer = await install(input);
    expect(answer.overrides).toEqual([{ feature: FEATURE, given: true }]);
    expect(await overrideOf()).toBe(true);
    const row = {
      action: 'overrides.setFeature',
      detail: {
        input: { tenantId: w.tenantId, key: FEATURE, enabled: true },
        ...{ reason: 'part of the trial', commandId: input.commandId },
      },
    };
    expect(await auditOf()).toMatchObject([row]);

    // Staff take it back: the same command says what it did and does not give it again.
    await authDb('admin').query(
      `update platform.tenant_overrides set features = '{}' where tenant_id = $1::uuid`,
      [w.tenantId],
    );
    expect(await install(input)).toEqual(answer);
    expect(await overrideOf()).toBeNull();
    expect(await auditOf()).toHaveLength(1);
    // Another command may.
    await install(command({ add: pins(beta), expectedVersion: 2, overrides }));
    expect(await overrideOf()).toBe(true);
    expect(await auditOf()).toHaveLength(2);
  });

  it('override: after a stop behind the version the same command gives it', async () => {
    const input = command({ overrides });
    at('written');
    await expect(install(input)).rejects.toThrow('stopped');
    setInstallSeam(null);
    expect(await versionsOf(w)).toEqual([2, 1]);
    expect(await overrideOf()).toBeNull();
    const answer = await install(input);
    expect(answer).toMatchObject({ version: 2, overrides: [{ feature: FEATURE, given: true }] });
    expect(await versionsOf(w)).toEqual([2, 1]);
    expect(await overrideOf()).toBe(true);
  });

  it('override: without the right to give features, or without a reason, nothing is installed', async () => {
    const without = install(command({ overrides }), ['tenants.write', 'config.edit']);
    expect(await outcome(without)).toEqual(FORBIDDEN);
    const silent = command({ overrides: [{ feature: FEATURE, reason: ' ' }] });
    expect(await outcome(install(silent))).toEqual(refusedWith('overrides[0].reason required'));
    await nothingWritten();
  });

  it('override: a key of the marketplace is refused, and nothing is installed', async () => {
    const market = { feature: 'market.x', reason: 'asked by telephone' };
    const input = command({ overrides: [...overrides, market] });
    expect(await outcome(install(input))).toEqual(refusedWith('overrides[1].feature by_consent'));
    await nothingWritten();
  });

  it('override: refused after the version is live, the answer says so', async () => {
    const unknown = { feature: 'no.such_feature', reason: 'a slip' };
    const answer = await install(command({ overrides: [unknown, ...overrides] }));
    expect(answer).toMatchObject({
      version: 2,
      overrides: [
        { feature: 'no.such_feature', given: false, code: 'unknown_feature' },
        { feature: FEATURE, given: true },
      ],
    });
    expect(await pinsOf(w)).toEqual(pins(base, alpha));
    expect(await overrideOf()).toBe(true);
  });
});
