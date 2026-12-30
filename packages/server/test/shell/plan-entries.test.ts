// The entries of the customer's plan pages (TUI08S16b): billing in the user menu for the billing
// user, usage in Settings for `manageMembers`, module settings for `customize` with
// `settings.module`, else locked for whoever could use it or buy it. Each with its right, without
// it, with the feature off, and for a second workspace whose features differ.
import { type PublicPlan, platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setPublicPlansForTests } from '../../src/shell/plans.ts';
import { testPlan } from '../billing/support.ts';
import { supportSession } from '../device/support.ts';
import { crmWorkspace, ROLE_NAMES, type RoleName, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { type Answered, freshApp, moduleOf, putInState, shellAnswer } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FEATURE = 'settings.module';
const BILLING = { key: 'billing', labelKey: 'billing:links.billing', to: '/billing' };
const USAGE = {
  key: 'usage',
  labelKey: 'billing:links.usage',
  icon: 'gauge',
  to: '/settings/usage',
};
const MODULES = {
  key: 'modules',
  labelKey: 'billing:links.modules',
  icon: 'boxes',
  to: '/settings/modules',
};
const LOCKED = { ...MODULES, to: '/module/modules', locked: 'plan' };

/** `one` lacks the module settings, `two` has them; the plans hold what their names say. */
let one: Workspace;
let two: Workspace;
const plan = { without: '', with: '' };

type Session = { cookie: string };
/** What a member has of the three entries, by place. */
async function entriesOf(ws: Workspace, session: Session) {
  const { user, settings } = await shellAnswer(session, ws.host, freshApp());
  const mine = (list: Answered[]) =>
    list.filter((e) => ['billing', 'usage', 'modules'].includes(e.key));
  return { user: mine(user), settings: mine(settings) };
}
const of = (ws: Workspace, role: RoleName) => entriesOf(ws, ws.members[role].session);

beforeAll(async () => {
  const mock = { mock: { url: 'http://unused.test' } } as Parameters<typeof testPlan>[0];
  plan.without = await testPlan(mock, 'pewithout', { features: ['core'] });
  plan.with = await testPlan(mock, 'pewith', { features: ['core', FEATURE] });
  one = await crmWorkspace(plan.without);
  two = await crmWorkspace(plan.with);
}, 180_000);

beforeEach(async () => {
  // The database is shared with other files: only the plans of this one are on offer.
  setPublicPlansForTests(
    async (): Promise<PublicPlan[]> =>
      (await platformApi().plans_public()).filter((p) => Object.values(plan).includes(p.key)),
  );
  await putInState(one.tenantId, {
    planKey: plan.without,
    billingUserId: one.members.viewer.userId,
  });
  await putInState(two.tenantId, { planKey: plan.with, billingUserId: two.members.admin.userId });
});
afterAll(async () => {
  setPublicPlansForTests(null);
  await removeSupportStaff();
});

describe('billing', () => {
  it("is the billing user's alone, whatever grants the others hold", async () => {
    for (const role of ROLE_NAMES) {
      expect((await of(one, role)).user, role).toEqual(role === 'viewer' ? [BILLING] : []);
      expect((await of(two, role)).user, role).toEqual(role === 'admin' ? [BILLING] : []);
    }
  });

  it('is nobody else’s when there is no billing user, nor a support session’s', async () => {
    const support = await supportSession(freshApp(), two.members.admin.userId, two);
    expect((await entriesOf(two, support)).user).toEqual([]);
    await putInState(two.tenantId, { planKey: plan.with, billingUserId: null });
    expect((await of(two, 'admin')).user).toEqual([]);
  });
});

describe('usage', () => {
  it('is there for manageMembers only, in every workspace', async () => {
    for (const ws of [one, two]) {
      for (const role of ROLE_NAMES) {
        const usage = (await of(ws, role)).settings.filter((e) => e.key === 'usage');
        expect(usage, role).toEqual(role === 'admin' ? [USAGE] : []);
      }
    }
  });
});

describe('module settings', () => {
  const modules = async (ws: Workspace, role: RoleName) =>
    (await of(ws, role)).settings.filter((e) => e.key === 'modules');

  it('with the feature: there for customize, and for nobody else', async () => {
    await putInState(two.tenantId, { planKey: plan.with, billingUserId: null });
    for (const role of ROLE_NAMES) {
      expect(await modules(two, role), role).toEqual(role === 'admin' ? [MODULES] : []);
    }
  });

  it('without it: locked for a holder of customize and for who can buy it', async () => {
    for (const role of ROLE_NAMES) {
      const told = role === 'admin' || role === 'viewer';
      expect(await modules(one, role), role).toEqual(told ? [LOCKED] : []);
      const { status, data } = await moduleOf(one.members[role].session, one.host, 'modules');
      expect(status, role).toBe(told ? 200 : 404);
      if (!told) continue;
      expect(data, role).toMatchObject({
        key: 'modules',
        labelKey: MODULES.labelKey,
        aboutKey: 'shell:moduleSettings.locked.what',
        reason: 'plan',
        canBuy: role === 'viewer',
      });
      expect((data as { plans: { key: string }[] }).plans.map((p) => p.key)).toEqual([plan.with]);
    }
  });

  it('without it and with no plan that has it on offer: nobody is told', async () => {
    setPublicPlansForTests(async () => []);
    for (const role of ROLE_NAMES) expect(await modules(one, role), role).toEqual([]);
  });
});
