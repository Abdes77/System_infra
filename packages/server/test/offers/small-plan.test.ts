// A small first plan, used from the first minute (TOF1S07b; Q42.108; docs/design/part-42.md 4.2): a
// running trial with the values of ./small-plan.ts, while the installation only observes. The first use
// works, what the offer leaves out is refused, and after the payment the plan's own numbers hold.
import { join } from 'node:path';
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, vi } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { seedTenant, signInAs } from '../../src/testing.ts';
import { subscribe } from '../billing/subscribed.ts';
import { crmVersion, ROLE_IDS } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  SMALL_FEATURES,
  SMALL_OFFER,
  SMALL_PLAN_LIMITS,
  SMALL_VIEW,
  type SmallCompany,
  smallPlanCases,
} from './small-plan.ts';
import { offerOf, putOn } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string };
const actor = { userId: null, staffId: null, requestId: 'small-plan-test' };
let company: SmallCompany;

beforeAll(async () => {
  const planKey = await seedPlan(['core', ...SMALL_FEATURES]);
  await withConn('migrator', 'platform', (c) =>
    c.query('update platform.plans set limits = $2::jsonb where key = $1', [
      planKey,
      JSON.stringify(SMALL_PLAN_LIMITS),
    ]),
  );
  const owner = `${unique('small')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('small'), plan: planKey, users: [owner] });
  const { tenantId, host } = tenant;
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version: await crmVersion() }],
    doc: { schemaVersion: 1, objects: [SMALL_VIEW] },
  });
  await setUserRoles(db, actor, tenant.users[owner] as string, [ROLE_IDS.admin]);
  await putOn(tenantId, await offerOf({ ...SMALL_OFFER, planKey }));
  company = { tenantId, host, session: await signInAs(owner, host) };
}, 120_000);
afterAll(() => purgeTenant(company.tenantId), 60_000);

smallPlanCases(
  () => company,
  () => subscribe(company.tenantId),
);
