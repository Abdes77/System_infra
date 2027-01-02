// The locks of the shell (autobuild/steps/TUI01S02.md, "Rules"): which modules that are sold apart a
// member is told about although the workspace does not have them, through `me.get` and
// `shell.module`, which must always agree. The plans are rows of `platform.plans`; the list the
// locks read holds only those of this file, because the database is shared with other files.
import type { ConfigObject } from '@erp/config';
import { type PublicPlan, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { stripeClient } from '../../src/billing/index.ts';
import { publicPlanList, setPublicPlansForTests } from '../../src/shell/plans.ts';
import type { ShellEntry } from '../../src/shell/registry.ts';
import { testPlan } from '../billing/support.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, ROLE_IDS, type RoleName, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  entry,
  freshApp,
  keysOf,
  meOf,
  moduleOf,
  presetLocked,
  putInState,
  shellAnswer,
  type TenantState,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const extra = vi.hoisted(() => ({ entries: [] as ShellEntry[] }));
vi.mock('../../src/shell/registry.ts', async (importActual) => {
  const actual = await importActual<typeof import('../../src/shell/registry.ts')>();
  return { ...actual, shellEntries: () => [...actual.shellEntries(), ...extra.entries] };
});
/** Called for each request that reads a module setting; what it throws, the read does. */
const setting = vi.hoisted(() => vi.fn());
vi.mock('../../src/settings-module/index.ts', async (importActual) => {
  const actual = await importActual<typeof import('../../src/settings-module/index.ts')>();
  return {
    ...actual,
    moduleSettingsFor: (ctx: Parameters<typeof actual.moduleSettingsFor>[0]) => {
      setting();
      return actual.moduleSettingsFor(ctx);
    },
  };
});

/** The feature of the module the tests sell apart; the workspace's plan `basic` lacks it. */
const FEATURE = 'calendar.view';
/** The other feature of a module that needs one of two; the plans of `plan` lack it. */
const SECOND = 'org.units';
const soldApart = { aboutKey: 'test:module.about' };
/** The module of the tests: whoever may customize would use it. */
const sold = (over: Partial<ShellEntry> = {}): ShellEntry =>
  entry('module', { feature: FEATURE, right: 'customize', soldApart, ...over });

const page = (key: string, more: object): ConfigObject =>
  ({
    id: newId(),
    kind: 'page',
    key,
    rev: 1,
    body: {
      title: { en: key },
      params: [],
      vars: [],
      root: { id: newId(), type: 'text', v: 1, settings: { text: { en: key } } },
      ...more,
    },
  }) as ConfigObject;
const pages = {
  plain: page('x_plain', {}),
  gated: page('x_gated', { feature: FEATURE }),
  others: page('x_others', { feature: FEATURE, roles: [ROLE_IDS.admin] }),
  second: page('x_second', { feature: SECOND }),
};

let ws: Workspace;
let support: { cookie: string };
/** `basic` lacks the feature, `full` has it, both public; `secret` has it and is not public. */
const plan = { basic: '', full: '', secret: '' };
/** The plans the locks read: the public ones among these keys. */
let listed: string[] = [];
const myPlans = async (): Promise<PublicPlan[]> =>
  (await platformApi().plans_public()).filter((p) => listed.includes(p.key));

const set = (state: Partial<TenantState> = {}) =>
  putInState(ws.tenantId, { planKey: plan.basic, ...state });
type Who = RoleName | 'support';
const sessionOf = (who: Who) => (who === 'support' ? support : ws.members[who].session);

/** What both answers say of the test's module for a member: they must agree. */
async function toldTo(who: Who): Promise<'plan' | 'trial' | 'open' | 'nothing'> {
  const session = sessionOf(who);
  const app = freshApp();
  const shell = await shellAnswer(session, ws.host, app);
  const shown = shell.menu.find((e) => e.key === 'module');
  const { status, data } = await moduleOf(session, ws.host, 'module', app);
  if (shown?.locked) {
    expect(shown.to).toBe('/module/module');
    expect(status, JSON.stringify(data)).toBe(200);
    expect((data as { reason: string }).reason).toBe(shown.locked);
    return shown.locked as 'plan' | 'trial';
  }
  expect(status, JSON.stringify(data)).toBe(404);
  // The same body whatever the reason is.
  expect(data).toEqual((await moduleOf(session, ws.host, 'no-such-module', app)).data);
  return shown ? 'open' : 'nothing';
}

beforeAll(async () => {
  const mock = { mock: { url: 'http://unused.test' } } as Parameters<typeof testPlan>[0];
  plan.basic = await testPlan(mock, 'lkbasic', { features: ['core'] });
  plan.full = await testPlan(mock, 'lkfull', { features: ['core', FEATURE] });
  plan.secret = await testPlan(mock, 'lksecret', { features: ['core', FEATURE], public: false });
  ws = await crmWorkspace(plan.basic, Object.values(pages));
  support = await supportSession(freshApp(), ws.members.admin.userId, ws);
}, 180_000);

beforeEach(async () => {
  extra.entries = [sold()];
  listed = Object.values(plan);
  setPublicPlansForTests(myPlans);
  await set();
  await overrideFeatures(ws.tenantId, { 'domains.custom': false });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  setPublicPlansForTests(null);
  await removeSupportStaff();
});

describe('a module the workspace does not have', () => {
  it('is locked when a public plan has it and the plan in force does not', async () => {
    expect(await toldTo('admin')).toBe('plan');
    const { menu } = await shellAnswer(ws.members.admin.session, ws.host);
    expect(menu[0]).toEqual({
      key: 'module',
      labelKey: 'test:module',
      to: '/module/module',
      locked: 'plan',
    });
  });

  it('is not told while it is not sold apart', async () => {
    const { soldApart: _, ...plain } = sold();
    extra.entries = [plain];
    expect(await toldTo('admin')).toBe('nothing');
  });

  it('is open, not locked, once the feature is on', async () => {
    await set({ planKey: plan.full });
    expect(await toldTo('admin')).toBe('open');
  });

  it('is told while a payment is overdue, and no longer once the workspace is read-only or shut', async () => {
    await set({ overdueDays: 2 });
    expect(await toldTo('admin')).toBe('plan');
    await set({ overdueDays: 15 });
    expect(await toldTo('admin')).toBe('nothing');
    await set({ overdueDays: 31 });
    const { session } = ws.members.admin;
    expect(await meOf(session, ws.host)).not.toHaveProperty('shell');
    expect((await moduleOf(session, ws.host, 'module')).status).toBe(402);
  });

  it('is told unless staff set shell.modules.locked to hide', async () => {
    await presetLocked(plan.basic, 'hide');
    try {
      expect(await toldTo('admin')).toBe('nothing');
      await presetLocked(plan.basic, 'show');
      expect(await toldTo('admin')).toBe('plan');
    } finally {
      await presetLocked(plan.basic, null);
    }
  });

  it('is not told to a member who could not use it', async () => {
    expect(await toldTo('viewer')).toBe('nothing');
    extra.entries = [sold({ right: { type: 'company', action: 'create' } })];
    expect(await toldTo('sales')).toBe('plan');
    expect(await toldTo('viewer')).toBe('nothing');
  });

  it('is not told when no public plan has it', async () => {
    listed = [plan.basic, plan.secret];
    expect(await toldTo('admin')).toBe('nothing');
  });

  it('is told when the plan in force is not public and lacks it', async () => {
    listed = [plan.full];
    expect(await toldTo('admin')).toBe('plan');
  });

  it('is told on a plan staff did not make public, which lacks it, in a trial too', async () => {
    const mock = { mock: { url: 'http://unused.test' } } as Parameters<typeof testPlan>[0];
    const lacking = await testPlan(mock, 'lkprivate', { features: ['core'], public: false });
    listed = [...listed, lacking];
    expect((await myPlans()).map((p) => p.key)).not.toContain(lacking);
    await set({ planKey: lacking });
    expect(await toldTo('admin')).toBe('plan');
    await set({ planKey: lacking, trialOff: [FEATURE] });
    expect(await toldTo('admin')).toBe('plan');
  });
});

describe('plan, trial and switched off by staff', () => {
  it('a trial that leaves the module of its plan out is "trial"', async () => {
    await set({ planKey: plan.full, trialOff: [FEATURE] });
    expect(await toldTo('admin')).toBe('trial');
  });

  it('an offer without an end leaves it out as a trial does', async () => {
    await set({ planKey: plan.full, trialOff: [FEATURE], noEnd: true });
    expect((await platformApi().billing_state(ws.tenantId)).state).toBe('active');
    expect(await toldTo('admin')).toBe('trial');
  });

  it('a trial of a plan without the module is "plan"', async () => {
    await set({ trialOff: [FEATURE] });
    expect(await toldTo('admin')).toBe('plan');
  });

  it('a module of the plan in force that staff switched off is not told, in a trial neither', async () => {
    await overrideFeatures(ws.tenantId, { [FEATURE]: false });
    try {
      await set({ planKey: plan.full });
      expect(await toldTo('admin')).toBe('nothing');
      await set({ planKey: plan.full, trialOff: ['records.csv'] });
      expect(await toldTo('admin')).toBe('nothing');
      // The plan lacks it anyway: that is what is said.
      await set();
      expect(await toldTo('admin')).toBe('plan');
    } finally {
      await overrideFeatures(ws.tenantId, { [FEATURE]: true });
      await set({ planKey: plan.full });
      expect(await toldTo('admin')).toBe('open');
      await removeOverride();
    }
  });
});

/** Takes the override of a feature away again: the plan alone decides. */
async function removeOverride(key: string = FEATURE): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      'update platform.tenant_overrides set features = features - $2 where tenant_id = $1::uuid',
      [ws.tenantId, key],
    ),
  );
}

describe('a module with two features, of which one is enough', () => {
  const two = (over: Partial<ShellEntry> = {}) => sold({ feature: [FEATURE, SECOND], ...over });
  /** Both features as staff set them for this workspace, whatever its plan contains. */
  const switched = (first: boolean, second: boolean) =>
    overrideFeatures(ws.tenantId, { [FEATURE]: first, [SECOND]: second });
  /** A public plan with the second feature only. */
  let other = '';
  beforeAll(async () => {
    const mock = { mock: { url: 'http://unused.test' } } as Parameters<typeof testPlan>[0];
    other = await testPlan(mock, 'lkother', { features: ['core', SECOND] });
  });
  beforeEach(() => {
    extra.entries = [two()];
    listed = [plan.basic, plan.full, other];
  });
  afterEach(async () => {
    await removeOverride();
    await removeOverride(SECOND);
  });
  const plansOffered = async () => {
    const { data } = await moduleOf(sessionOf('admin'), ws.host, 'module');
    return (data as { plans: { key: string }[] }).plans.map((p) => p.key).sort();
  };

  it('is open with the first, with the second and with both', async () => {
    for (const soldHere of [true, false]) {
      const { soldApart: _, ...plain } = two();
      extra.entries = [soldHere ? two() : plain];
      for (const [first, second] of [
        [true, false],
        [false, true],
        [true, true],
      ] as const) {
        await switched(first, second);
        expect(await toldTo('admin'), `${first} ${second}`).toBe('open');
      }
    }
  });

  it('is not there with neither, while it is not sold apart', async () => {
    const { soldApart: _, ...plain } = two();
    extra.entries = [plain];
    expect(await toldTo('admin')).toBe('nothing');
  });

  it('is locked with neither, when a public plan contains the first or the second alone', async () => {
    listed = [plan.basic, plan.full];
    expect(await toldTo('admin')).toBe('plan');
    expect(await plansOffered()).toEqual([plan.full]);
    listed = [plan.basic, other];
    expect(await toldTo('admin')).toBe('plan');
    expect(await plansOffered()).toEqual([other]);
    listed = [plan.basic, plan.full, other];
    expect(await plansOffered()).toEqual([plan.full, other].sort());
  });

  it('is not told when no public plan contains either', async () => {
    listed = [plan.basic, plan.secret];
    expect(await toldTo('admin')).toBe('nothing');
  });

  it('is not sold again when the plan in force contains one of them', async () => {
    // Staff switched it off here; the other public plan contains the other feature.
    await switched(false, false);
    for (const planKey of [plan.full, other]) {
      await set({ planKey });
      expect(await toldTo('admin'), planKey).toBe('nothing');
    }
  });

  it('is "trial" when the trial leaves out the one of the plan, not when only the other', async () => {
    await set({ planKey: plan.full, trialOff: [FEATURE] });
    expect(await toldTo('admin')).toBe('trial');
    expect(await plansOffered()).toEqual([plan.full]);
    await set({ planKey: other, trialOff: [FEATURE, SECOND] });
    expect(await toldTo('admin')).toBe('trial');
    expect(await plansOffered()).toEqual([other]);
    // The plan does not contain what the trial leaves out: that is no reason.
    await switched(false, false);
    await set({ planKey: plan.full, trialOff: [SECOND] });
    expect(await toldTo('admin')).toBe('nothing');
    await set({ planKey: other, trialOff: [FEATURE] });
    expect(await toldTo('admin')).toBe('nothing');
  });

  it('names its page also when the page asks for the second feature itself', async () => {
    for (const object of [pages.gated, pages.second]) {
      extra.entries = [two({ right: undefined, opens: { page: object.key } })];
      expect(await toldTo('viewer'), object.key).toBe('plan');
      const { menu } = await shellAnswer(sessionOf('viewer'), ws.host);
      expect(
        menu.find((e) => e.key === 'module'),
        object.key,
      ).toMatchObject({
        locked: 'plan',
        pageId: object.id,
      });
    }
  });
});

describe('the billing user', () => {
  it('sees the lock of a module he has no right to; another member without it does not', async () => {
    await set({ billingUserId: ws.members.viewer.userId });
    expect(await toldTo('viewer')).toBe('plan');
    expect(await toldTo('limited')).toBe('nothing');
    // The right decides again once the feature is on.
    await set({ billingUserId: ws.members.viewer.userId, planKey: plan.full });
    expect(await toldTo('viewer')).toBe('nothing');
  });

  it('is not a support session acting as him: that one sees what the grants give', async () => {
    await set({ billingUserId: ws.members.admin.userId });
    extra.entries = [sold({ right: 'billingUser' })];
    expect(await toldTo('admin')).toBe('plan');
    expect(await toldTo('support')).toBe('nothing');
    extra.entries = [sold()];
    expect(await toldTo('support')).toBe('plan');
  });

  it('and the holders of customize are told of a module whose record type does not exist yet', async () => {
    extra.entries = [sold({ right: { type: 'post', action: 'read' } })];
    await set({ billingUserId: ws.members.viewer.userId });
    expect(await toldTo('admin')).toBe('plan');
    expect(await toldTo('viewer')).toBe('plan');
    expect(await toldTo('sales')).toBe('nothing');
  });
});

describe('the page of a locked module', () => {
  const opening = (object: ConfigObject) =>
    sold({ right: undefined, opens: { page: object.key }, icon: 'calendar-clock' });
  const lockOf = async (who: Who) =>
    (await shellAnswer(sessionOf(who), ws.host)).menu.find((e) => e.key === 'module');

  it('is named by its id, whether or not the page itself names the feature', async () => {
    for (const object of [pages.plain, pages.gated]) {
      extra.entries = [opening(object)];
      expect(await toldTo('viewer'), object.key).toBe('plan');
      expect(await lockOf('viewer'), object.key).toEqual({
        key: 'module',
        labelKey: 'test:module',
        to: '/module/module',
        icon: 'calendar-clock',
        locked: 'plan',
        pageId: object.id,
      });
    }
  });

  it('is not named to a member whose roles do not include it, nor when the app has none', async () => {
    extra.entries = [opening(pages.others)];
    expect(await toldTo('viewer')).toBe('plan');
    expect(await lockOf('viewer')).not.toHaveProperty('pageId');
    expect(await lockOf('admin')).toMatchObject({ pageId: pages.others.id });
    extra.entries = [sold({ opens: { page: 'no_such_page' } })];
    expect(await lockOf('admin')).toMatchObject({ locked: 'plan' });
    expect(await lockOf('admin')).not.toHaveProperty('pageId');
  });

  it('stays closed: the configuration of the member does not hold it', async () => {
    extra.entries = [opening(pages.gated)];
    await lockOf('viewer');
    const res = await freshApp().as(sessionOf('viewer'), ws.host).call('config.resolved');
    const { config } = res.data as { config: { pages: { id: string }[] } };
    expect(config.pages.map((p) => p.id)).toContain(pages.plain.id);
    expect(config.pages.map((p) => p.id)).not.toContain(pages.gated.id);
  });

  it('has no number, and the entry is drawn by the page once the feature is on', async () => {
    const count = vi.fn(() => 3);
    extra.entries = [{ ...opening(pages.gated), number: { textKey: 'test:x', count } }];
    expect((await shellAnswer(sessionOf('viewer'), ws.host)).numbers).toEqual([]);
    expect(count).not.toHaveBeenCalled();
    await set({ planKey: plan.full });
    const { menu, numbers } = await shellAnswer(sessionOf('viewer'), ws.host);
    expect(keysOf(menu)).toBe('');
    expect(numbers).toEqual([
      { key: 'module', pageId: pages.gated.id, count: 3, textKey: 'test:x' },
    ]);
  });
});

describe('the domain of the workspace, the one module of the product that is sold apart', () => {
  it('is locked in Settings at its place, and brings the menu entry "Settings" with it', async () => {
    extra.entries = [];
    const domainPlan = await testPlan(
      { mock: { url: 'http://unused.test' } } as Parameters<typeof testPlan>[0],
      'lkdomain',
      { features: ['core', 'domains.custom'] },
    );
    listed = [plan.basic, domainPlan];
    await overrideFeatures(ws.tenantId, { 'design.packs': true, 'email.domains': true });
    await set({ billingUserId: ws.members.viewer.userId });
    const admin = await shellAnswer(sessionOf('admin'), ws.host);
    expect(keysOf(admin.settings)).toMatch(/\bdesign domain email\b/);
    expect(admin.settings.find((e) => e.key === 'domain')).toEqual({
      key: 'domain',
      labelKey: 'shell:domain.menu',
      to: '/module/domain',
      icon: 'globe',
      locked: 'plan',
    });
    // The billing user has no setting of his own, only what he can buy.
    const viewer = await shellAnswer(sessionOf('viewer'), ws.host);
    expect(keysOf(viewer.settings)).toBe('domain');
    expect(keysOf(viewer.menu)).toBe('settings');
    expect(keysOf((await shellAnswer(sessionOf('sales'), ws.host)).menu)).toBe('');
    expect(await moduleOf(sessionOf('viewer'), ws.host, 'domain')).toMatchObject({
      status: 200,
      data: { aboutKey: 'shell:domain.about', plans: [{ key: domainPlan }] },
    });
  });
});

describe('what is read', () => {
  it('no list, no setting and no Stripe while nothing could be locked', async () => {
    const list = vi.fn(myPlans);
    setPublicPlansForTests(list);
    setting.mockClear();
    const asked = vi.fn();
    stripeClient().on('request', asked);
    try {
      await meOf(sessionOf('viewer'), ws.host);
      expect(list).not.toHaveBeenCalled();
      // The list, but not the setting, when no plan has the module.
      listed = [plan.basic];
      await meOf(sessionOf('admin'), ws.host);
      expect(list).toHaveBeenCalledTimes(1);
      expect(setting).not.toHaveBeenCalled();
      // Both for a lock, and never Stripe.
      listed = Object.values(plan);
      await meOf(sessionOf('admin'), ws.host);
      expect(setting).toHaveBeenCalledTimes(1);
      expect(asked).not.toHaveBeenCalled();
      // The page of the module does ask, so the count above counts.
      await moduleOf(sessionOf('admin'), ws.host, 'module');
      expect(asked).toHaveBeenCalled();
    } finally {
      stripeClient().off('request', asked);
    }
  });

  it('answers without locks, and logs it, when the plans or the setting cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failures = () => warn.mock.calls.filter(([event]) => event === 'shell.locks.read_failed');
    setPublicPlansForTests(
      publicPlanList(() => ({ plans_public: () => Promise.reject(new Error('no platform')) })),
    );
    expect(await toldTo('admin')).toBe('nothing');
    expect(keysOf((await shellAnswer(sessionOf('admin'), ws.host)).menu)).toBe('settings');
    expect(failures()[0]?.[1]).toEqual({ tenantId: ws.tenantId, error: 'no platform' });

    setPublicPlansForTests(myPlans);
    expect(await toldTo('admin')).toBe('plan');
    setting.mockImplementation(() => {
      throw new Error('no preset');
    });
    expect(await toldTo('admin')).toBe('nothing');
    setting.mockReset();
    expect(failures().at(-1)?.[1]).toEqual({ tenantId: ws.tenantId, error: 'no preset' });
  });

  it('keeps the plans five minutes, and asks again after a failure', async () => {
    let now = 1_000;
    const plans_public = vi
      .fn<() => Promise<PublicPlan[]>>()
      .mockRejectedValueOnce(new Error('no platform'))
      .mockImplementation(async () => []);
    const read = publicPlanList(
      () => ({ plans_public }),
      () => now,
    );
    await expect(read()).rejects.toThrow('no platform');
    await read();
    now += 5 * 60_000 - 1;
    await read();
    expect(plans_public).toHaveBeenCalledTimes(2);
    now += 1;
    await read();
    expect(plans_public).toHaveBeenCalledTimes(3);
  });
});
