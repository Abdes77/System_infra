// No staff procedure returns the records of a tenant (docs/ARCHITECTURE.md section 13). A tenant
// holds one record whose every text value contains a sentinel string; every staff procedure
// implemented so far is called for that tenant and the sentinel appears in no answer, whatever the
// status. `tenants.export` (added in S075) and `tenants.delete` are the ones left out, by name;
// S076 extends this test to the whole staff contract.
import { adminContract, procedurePaths } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { testApp } from '@erp/server/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { COMPANY, COMPANY_FIELDS, crmWorkspace, unique, type Workspace } from './support.ts';

const SENTINEL = 'zq9sentinel7x4k';
/** Not called here: `tenants.export` returns record data by design (S075); `tenants.delete` ends the tenant (S075). */
const LEFT_OUT = new Set(['tenants.export', 'tenants.delete']);

const staff = staffApp();
let ws: Workspace;
let owner: StaffTestSession;

beforeAll(async () => {
  ws = await crmWorkspace();
  owner = await signInStaff('owner');
  const created = await testApp()
    .as(ws.session, ws.host)
    .call('records.create', {
      typeId: COMPANY,
      values: {
        [COMPANY_FIELDS.name]: `Acme ${SENTINEL}`,
        [COMPANY_FIELDS.website]: `https://${SENTINEL}.example.test`,
        [COMPANY_FIELDS.email]: `${SENTINEL}@example.test`,
        [COMPANY_FIELDS.address]: `${SENTINEL} street 1`,
      },
    });
  expect(created.status, JSON.stringify(created.data)).toBe(200);
});

describe('no record data in a staff answer', () => {
  it('the tenant holds the record', async () => {
    const listed = await testApp()
      .as(ws.session, ws.host)
      .call('records.list', { typeId: COMPANY });
    expect(JSON.stringify(listed.data)).toContain(SENTINEL);
  });

  it('every implemented staff procedure answers without the sentinel', async () => {
    const tenantId = ws.tenantId;
    const crm = (await staff.call('templates.list', {}, owner.cookie)).data as {
      templates: { id: string; key: string; latestVersion: number }[];
    };
    const template = crm.templates.find((t) => t.key === 'crm');
    const templateId = template?.id as string;
    const version = template?.latestVersion as number;
    const member = (await staff.call('tenants.get', { tenantId }, owner.cookie)).data as {
      members: { userId: string }[];
    };
    const other = { subdomain: unique('nr'), ownerEmail: `${unique('o')}@example.test` };

    const inputs: Record<string, unknown> = {
      'staff.me': undefined,
      'tenants.list': { search: ws.host.split('.')[0] },
      'tenants.get': { tenantId },
      'tenants.plans': undefined,
      'tenants.create': { name: 'Other', planKey: 'standard', ...other },
      'tenants.close': { tenantId: newId() },
      'templates.list': undefined,
      'templates.get': { templateId },
      'templates.create': { key: unique('k').slice(0, 16), name: 'Throwaway' },
      'templates.draftGet': { templateId },
      'templates.draftApply': { templateId, draftRev: 0, ops: [] },
      'templates.publish': { templateId: newId() },
      'templates.versions': { templateId },
      'upgrades.candidates': { templateId, version },
      'upgrades.plan': { tenantIds: [tenantId], target: { templateId, version } },
      'upgrades.apply': { tenantIds: [tenantId], target: { templateId, version } },
      'upgrades.rollback': { tenantId },
      'tenantConfig.draftGet': { tenantId },
      'tenantConfig.draftApply': { tenantId, expectedRev: 0, ops: [] },
      'tenantConfig.draftDiscard': { tenantId, expectedRev: 0 },
      'tenantConfig.publish': { tenantId, baseVersion: 1, expectedRev: 0 },
      'tenantConfig.versions': { tenantId },
      'tenantConfig.rollback': { tenantId, toVersion: 1 },
      'overrides.get': { tenantId },
      'overrides.setPlan': { tenantId, planKey: 'standard' },
      'overrides.setFeature': { tenantId, key: 'builder', enabled: null },
      'overrides.setLimit': { tenantId, key: 'projects', value: null },
      'overrides.setGrace': { tenantId, graceDays: 14 },
      'support.start': { tenantId, userId: member.members[0]?.userId, reason: 'sentinel test' },
    };
    // A procedure added to the contract must be listed here or left out by name.
    const paths = procedurePaths(adminContract).filter((p) => !LEFT_OUT.has(p));
    expect(Object.keys(inputs).sort()).toEqual([...paths].sort());

    for (const [name, input] of Object.entries(inputs)) {
      const res = await staff.call(name, input, owner.cookie);
      expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBeLessThan(500);
      expect(res.status, name).not.toBe(501);
      expect(JSON.stringify(res.data).toLowerCase(), name).not.toContain(SENTINEL);
    }
  });
});
