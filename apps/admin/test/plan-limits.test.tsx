// The row "Roles per user" on a customer's plan tab (QU02.4): 200 unless the plan or an override
// sets a whole number of 0 or more; 0 is a value (no role at all). The app's real API client is
// used; only oRPC's link, the part that sends, is a fake under it.
import type { Overrides } from '@erp/api-contract-admin';
import { ROLES_PER_USER_DEFAULT, ROLES_PER_USER_KEY } from '@erp/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlanTab } from '../src/views/tenants/plan';
import { mount, tx } from './staff-page';

const server = vi.hoisted(() => ({
  /** The `roles.perUser` entry of `overrides.get`; null: neither plan nor override sets it. */
  limit: null as null | { plan: number | null; override: number | null },
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[]): Promise<unknown> {
      const name = path.join('.');
      if (name === 'plans.list') return { plans: [] };
      if (name !== 'overrides.get') throw new Error(`not asked for: ${name}`);
      const set = server.limit;
      return {
        tenantId: 't1',
        planKey: 'pro',
        planName: 'Pro',
        features: [],
        limits: set
          ? [{ key: 'roles.perUser', ...set, effective: set.override ?? set.plan ?? 0 }]
          : [],
        billing: {
          state: 'ok',
          pastDueSince: null,
          graceDays: 14,
          graceUntil: null,
          lockAt: null,
          daysLeft: null,
          locked: false,
          shutDays: 30,
          shutUntil: null,
          stage: 'ok',
          restrictedAt: null,
          shutAt: null,
          billingState: 'active',
          trialEndsAt: null,
          policy: null,
          effectivePolicy: 'default',
          override: null,
        },
      } satisfies Overrides;
    }
  },
}));

let page: Awaited<ReturnType<typeof mount>> | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  server.limit = null;
});

/** Draws the tab and reads the row. */
const row = async (canWrite = true) => {
  page = await mount(<PlanTab tenantId="t1" canWrite={canWrite} />);
  const found = page.host.querySelector<HTMLElement>(`tr[data-limit="${ROLES_PER_USER_KEY}"]`);
  if (!found) throw new Error('the row of roles per user is missing');
  const slot = (name: string) => found.querySelector(`[data-slot="limit-${name}"]`)?.textContent;
  return {
    host: page.host,
    element: found,
    values: ['default', 'plan', 'override', 'effective'].map(slot),
  };
};

const byDefault = () => tx('limitZero.default', { value: '200' });

describe('roles per user on the plan tab', () => {
  it('takes the key and the default of the permissions', () => {
    expect([ROLES_PER_USER_KEY, ROLES_PER_USER_DEFAULT]).toEqual(['roles.perUser', 200]);
  });

  it('is there without any value, named, with its key below, and 200 holds', async () => {
    const { element, values } = await row();
    expect(values).toEqual(['200', '–', '–', byDefault()]);
    const header = element.querySelector('th[scope="row"]');
    expect([...(header?.querySelectorAll('span') ?? [])].map((s) => s.textContent)).toEqual([
      tx('limitNames.roles_perUser'),
      ROLES_PER_USER_KEY,
    ]);
  });

  it("shows the plan's value as what holds", async () => {
    server.limit = { plan: 300, override: null };
    expect((await row()).values).toEqual(['200', '300', '–', '300']);
  });

  it('shows an override as what holds', async () => {
    server.limit = { plan: 300, override: 250 };
    expect((await row()).values).toEqual(['200', '300', '250', '250']);
  });

  it('an override of 0 holds, not 200', async () => {
    server.limit = { plan: 300, override: 0 };
    expect((await row()).values).toEqual(['200', '300', '0', '0']);
  });

  it('a plan value of 0 holds', async () => {
    server.limit = { plan: 0, override: null };
    expect((await row()).values).toEqual(['200', '0', '–', '0']);
  });

  it.each([-1, 1.5])('a value that does not count (%s) leaves 200', async (value) => {
    server.limit = { plan: value, override: null };
    expect((await row()).values[3]).toBe(byDefault());
  });

  it('without plans.write the row is there and no form', async () => {
    server.limit = { plan: null, override: 250 };
    const { host, element, values } = await row(false);
    expect(values).toEqual(['200', '–', '250', '250']);
    expect(element.querySelector('button')).toBeNull();
    expect(host.querySelector('form')).toBeNull();
    expect(host.querySelector('#limit-key')).toBeNull();
  });
});
