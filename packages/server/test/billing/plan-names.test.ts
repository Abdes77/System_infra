// The plan's name in `billing.status` (TUI08S01; autobuild/SPEC.md section 5, M2): a public plan
// shows the name staff gave it, a private or retired one its key; the names are read once in five
// minutes; a failed read shows the key, is not kept and never fails the answer.
import type { PublicPlan } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { planNames } from '../../src/billing/plan-names.ts';
import { PLAN_LIST_TTL_MS } from '../../src/billing/plugin.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { type BillingRig, billingRig, testPlan } from './support.ts';

const plan = (key: string, name: string): PublicPlan => ({
  key,
  name,
  description: {},
  seatMin: 1,
  seatMax: null,
  sort: 0,
  features: [],
  limits: {},
});

/** A stand-in of `plans_public` that counts its reads. */
function platformOf(read: () => Promise<PublicPlan[]>) {
  const plans_public = vi.fn(read);
  return { plans_public };
}

describe('planNames', () => {
  it('gives the name of a public plan, and the key of a plan that is not listed or has no name', async () => {
    const platform = platformOf(async () => [plan('gold', 'Gold plan'), plan('bare', '')]);
    const name = planNames({ platform });
    expect(await name('gold')).toBe('Gold plan');
    expect(await name('secret_deal')).toBe('secret_deal');
    expect(await name('bare')).toBe('bare');
    expect(await name('constructor')).toBe('constructor');
    expect(platform.plans_public).toHaveBeenCalledTimes(1);
  });

  it('reads once for 100 calls within five minutes, also when they come together, and again after', async () => {
    expect(PLAN_LIST_TTL_MS).toBe(5 * 60_000);
    let at = 1_000;
    let current = 'Gold plan';
    const platform = platformOf(async () => [plan('gold', current)]);
    const name = planNames({ platform, now: () => at });
    const together = await Promise.all(Array.from({ length: 50 }, () => name('gold')));
    expect(new Set(together)).toEqual(new Set(['Gold plan']));
    current = 'Gold plan 2';
    for (let i = 0; i < 50; i++) {
      at = 1_000 + Math.floor((i / 49) * (PLAN_LIST_TTL_MS - 1));
      expect(await name('gold')).toBe('Gold plan');
    }
    expect(platform.plans_public).toHaveBeenCalledTimes(1);
    at = 1_000 + PLAN_LIST_TTL_MS;
    expect(await name('gold')).toBe('Gold plan 2');
    expect(platform.plans_public).toHaveBeenCalledTimes(2);
  });

  it('shows the key when the read fails, however it fails, and asks again at the next call', async () => {
    const failures: (() => Promise<PublicPlan[]>)[] = [
      () => Promise.reject(new Error('platform database away')),
      () => {
        throw new Error('no configuration');
      },
    ];
    const platform = platformOf(
      () => failures.shift()?.() ?? Promise.resolve([plan('gold', 'Gold plan')]),
    );
    const name = planNames({ platform });
    expect(await name('gold')).toBe('gold');
    expect(await name('gold')).toBe('gold');
    expect(await name('gold')).toBe('Gold plan');
    expect(await name('gold')).toBe('Gold plan');
    expect(platform.plans_public).toHaveBeenCalledTimes(3);
  });

  it('shows the key when a read fails after the names were kept, and the name once it works again', async () => {
    let at = 0;
    let down = false;
    const platform = platformOf(async () => {
      if (down) throw new Error('platform database away');
      return [plan('gold', 'Gold plan')];
    });
    const name = planNames({ platform, ttlMs: 1_000, now: () => at });
    expect(await name('gold')).toBe('Gold plan');
    at = 1_000;
    down = true;
    expect(await name('gold')).toBe('gold');
    down = false;
    expect(await name('gold')).toBe('Gold plan');
    expect(platform.plans_public).toHaveBeenCalledTimes(3);
  });
});

describe('billing.status', () => {
  let rig: BillingRig;
  const plans = { open: '', hidden: '', retired: '' };
  const spaces: Partial<Record<keyof typeof plans, Workspace>> = {};

  beforeAll(async () => {
    rig = await billingRig();
    // Every plan before the first call: this process keeps the names for five minutes.
    plans.open = await testPlan(rig, 'pnopen');
    plans.hidden = await testPlan(rig, 'pnhidden', { public: false });
    plans.retired = await testPlan(rig, 'pnretired', { status: 'retired' });
    [spaces.open, spaces.hidden, spaces.retired] = await Promise.all([
      crmWorkspace(plans.open),
      crmWorkspace(plans.hidden),
      crmWorkspace(plans.retired),
    ]);
  }, 180_000);
  afterAll(async () => {
    await rig?.close();
  });

  it('names a public plan as staff named it, and a private or retired plan by its key only', async () => {
    const app = testApp();
    const statusOf = async (which: keyof typeof plans) => {
      const ws = spaces[which] as Workspace;
      const res = await answer<{ plan: { key: string; name: string } }>(
        app.as(ws.members.admin.session, ws.host).call('billing.status'),
      );
      expect(res.status, which).toBe(200);
      return res.data;
    };
    expect((await statusOf('open')).plan).toEqual({
      key: plans.open,
      name: `Plan ${plans.open}`,
    });
    for (const which of ['hidden', 'retired'] as const) {
      const status = await statusOf(which);
      expect(status.plan, which).toEqual({ key: plans[which], name: plans[which] });
      expect(JSON.stringify(status), which).not.toContain(`Plan ${plans[which]}`);
    }
  });
});
