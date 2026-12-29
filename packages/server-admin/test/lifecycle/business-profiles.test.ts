// The hourly part `businessProfiles` (Q41.2304 point 3): a closed tenant has no jobs, so this part
// deletes what was read of its Google Business Profile, whichever way it was closed. Each test has a
// cursor of its own and only the tenants of this file.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { forgetBusinessProfile } from '@erp/server/advertising/business-profile';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BATCH,
  businessProfiles,
  businessProfilesCursor,
  CLOSING_BATCH,
  type ClosedTenants,
  type ClosingTenants,
  createBusinessProfiles,
} from '../../src/lifecycle/business-profiles.ts';
import { LIFECYCLE_HOURLY } from '../../src/lifecycle/index.ts';
import type { LifecyclePartContext } from '../../src/lifecycle/operations.ts';
import {
  forgottenOf,
  profileOf,
  putProfile,
  tenantWithProfile,
} from './business-profile-support.ts';

type Forget = typeof forgetBusinessProfile;
vi.mock('@erp/server/advertising/business-profile', async (original) => {
  const real = await original<{ forgetBusinessProfile: Forget }>();
  return { ...real, forgetBusinessProfile: vi.fn(real.forgetBusinessProfile) };
});
const forget = vi.mocked(forgetBusinessProfile);
let real: Forget;

const NOW = new Date('2027-03-01T09:00:00.000Z');

const prefixes: string[] = [];
/** A walk of its own; `left` is asked before each tenant. */
function walk(tenantIds?: readonly string[], left: () => number = () => 60_000) {
  const cursorPrefix = `test-${newId()}`;
  prefixes.push(cursorPrefix);
  return { now: NOW, left, cursorPrefix, ...(tenantIds ? { tenantIds } : {}) };
}
const cursorOf = async (ctx: LifecyclePartContext) =>
  withConn('migrator', 'platform', async (c) => {
    const [found] = await c.query('select cursor from platform.job_cursors where name = $1', [
      businessProfilesCursor(ctx.cursorPrefix),
    ]);
    return JSON.parse(String(found?.cursor));
  });
const placeOf = async (ctx: LifecyclePartContext) => (await cursorOf(ctx)).after;
/** For the tests of the walk in order of id: nobody was closed lately. */
const nobody: ClosingTenants = async () => [];
const setClosedAt = (tenantId: string, at: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update platform.tenants set closed_at = $2::timestamptz where id = $1::uuid', [
      tenantId,
      at,
    ]),
  );

beforeAll(async () => {
  real = (
    await vi.importActual<{ forgetBusinessProfile: Forget }>(
      '@erp/server/advertising/business-profile',
    )
  ).forgetBusinessProfile;
});
beforeEach(() => {
  forget.mockReset();
  forget.mockImplementation(real);
});
afterAll(async () => {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name = any($1::text[])', [
      prefixes.map(businessProfilesCursor),
    ]),
  );
});

describe('the hourly part businessProfiles', () => {
  it('is in the list of the tick', () => {
    expect(LIFECYCLE_HOURLY.businessProfiles).toBe(businessProfiles);
  });

  it('deletes the row of a closed tenant, and leaves an open one with the same location alone', async () => {
    const closed = await tenantWithProfile('closed');
    const open = await tenantWithProfile();
    const ofOpen = await profileOf(open);
    const ctx = walk([closed, open]);
    const detail = { looked: 1, forgotten: 1, gone: 0, failed: 0 };
    expect(await businessProfiles(ctx)).toEqual({ ran: true, units: 1, detail });
    expect(await profileOf(closed)).toBeNull();
    expect(await forgottenOf(closed)).toHaveLength(1);

    // Without a row nothing is written; one that is written late is found at the next run.
    expect(await businessProfiles(ctx)).toMatchObject({ units: 0, detail: { looked: 1 } });
    expect(await forgottenOf(closed)).toHaveLength(1);
    await putProfile(closed);
    expect(await businessProfiles(ctx)).toMatchObject({ units: 1 });
    expect(await profileOf(closed)).toBeNull();
    expect(await profileOf(open)).toBe(ofOpen);
  });

  it('goes on where it stopped with 450 closed tenants, passes over those that are gone, and starts over', async () => {
    const tenants = [
      await tenantWithProfile('closed'),
      await tenantWithProfile('closed'),
      await tenantWithProfile('closed'),
    ];
    const open = await tenantWithProfile();
    const ofOpen = await profileOf(open);
    const ids = Array.from({ length: 450 }, () => newId());
    // One in each of the three runs; the others are gone.
    for (const [i, at] of [10, 399, 449].entries()) ids[at] = tenants[i] as string;
    const asked: (string | null)[] = [];
    const closed: ClosedTenants = async (after, limit) => {
      asked.push(after);
      expect(limit).toBe(BATCH);
      const from = after === null ? 0 : ids.indexOf(after) + 1;
      return ids.slice(from, from + limit);
    };
    const part = createBusinessProfiles({ closed, closing: nobody });
    const ctx = walk();
    const left = async () =>
      (await Promise.all(tenants.map(profileOf))).map((found) => found !== null);
    const detail = (looked: number) => ({ looked, forgotten: 1, gone: looked - 1, failed: 0 });
    expect(await part(ctx)).toEqual({ ran: true, units: 1, detail: detail(200) });
    expect(await left()).toEqual([false, true, true]);
    expect(await part(ctx)).toEqual({ ran: true, units: 1, detail: detail(200) });
    expect(await left()).toEqual([false, false, true]);
    expect(await part(ctx)).toEqual({ ran: true, units: 1, detail: detail(50) });
    expect(await left()).toEqual([false, false, false]);
    expect(await placeOf(ctx)).toBeNull();
    expect(await part(ctx)).toMatchObject({ units: 0, detail: { looked: 200, gone: 199 } });
    expect(asked).toEqual([null, ids[199], ids[399], null]);
    expect(await profileOf(open)).toEqual(ofOpen);
  }, 60_000);

  it('stops when under a second is left, and a tenant that fails holds nobody up', async () => {
    const tenants = [
      await tenantWithProfile('closed'),
      await tenantWithProfile('closed'),
      await tenantWithProfile('closed'),
    ];
    const ids = [...tenants].sort();
    const [first, second, third] = ids as [string, string, string];
    forget.mockImplementation((tenantId, by) =>
      tenantId === first ? Promise.reject(new Error('its database is away')) : real(tenantId, by),
    );
    const part = createBusinessProfiles({ closing: nobody });
    const times = [5_000, 1_000, 999];
    const ctx = walk(ids, () => times.shift() ?? 0);
    expect(await part(ctx)).toEqual({
      ran: true,
      units: 1,
      detail: { looked: 2, forgotten: 1, gone: 0, failed: 1, stopped: 'budget' },
    });
    expect(await placeOf(ctx)).toBe(second);
    expect(await profileOf(third)).not.toBeNull();
    // No time at all: the place stays.
    expect(await part(ctx)).toMatchObject({ units: 0, detail: { looked: 0 } });
    expect(await placeOf(ctx)).toBe(second);

    const later = { ...ctx, left: () => 60_000 };
    expect(await part(later)).toMatchObject({ units: 1, detail: { looked: 1 } });
    expect(await profileOf(third)).toBeNull();
    expect(await placeOf(ctx)).toBeNull();
    // The next round comes to the one that failed.
    forget.mockImplementation(real);
    expect(await part(later)).toMatchObject({ units: 1, detail: { looked: 3 } });
    expect(await profileOf(first)).toBeNull();
  }, 60_000);

  it('goes in the order of closing first, on from its place when several closed at one moment', async () => {
    const tenants = [
      await tenantWithProfile('closed'),
      await tenantWithProfile('closed'),
      await tenantWithProfile('closed'),
    ];
    const [early, ...late] = [...tenants].sort().reverse() as [string, string, string];
    const [second, third] = late.sort() as [string, string];
    // The one with the highest id was closed first, the others in one transaction.
    await setClosedAt(early, '2027-02-28T10:00:00.000001Z');
    await setClosedAt(second, '2027-02-28T10:00:00.000002Z');
    await setClosedAt(third, '2027-02-28T10:00:00.000002Z');
    const times = [5_000, 1_000, 999];
    const ctx = walk(tenants, () => times.shift() ?? 0);
    expect(await businessProfiles(ctx)).toMatchObject({
      units: 2,
      detail: { looked: 2, stopped: 'budget' },
    });
    expect(forget.mock.calls.map(([id]) => id)).toEqual([early, second]);
    expect(await cursorOf(ctx)).toEqual({
      after: null,
      closing: { at: '2027-02-28T10:00:00.000002Z', id: second },
    });

    forget.mockClear();
    const later = { ...ctx, left: () => 60_000 };
    expect(await businessProfiles(later)).toMatchObject({ units: 1, detail: { looked: 3 } });
    // The walk in order of id comes behind it and leaves out the one that was just looked at.
    expect(forget.mock.calls.map(([id]) => id)).toEqual([third, second, early]);
    expect((await cursorOf(ctx)).closing.at).toBe('2027-02-28T09:00:00.000Z');
  }, 60_000);

  it('looks at a tenant every hour for a day after its closing, so a deletion that failed is made up for', async () => {
    const a = await tenantWithProfile('closed');
    await setClosedAt(a, NOW.toISOString());
    // The walk in order of id is somewhere else.
    const part = createBusinessProfiles({ closed: async () => [] });
    const ctx = walk([a]);
    const hour = (n: number) => part({ ...ctx, now: new Date(NOW.getTime() + n * 3_600_000) });
    forget.mockRejectedValueOnce(new Error('its database is away'));
    expect(await hour(0)).toMatchObject({ units: 0, detail: { looked: 1, failed: 1 } });
    expect(await hour(1)).toMatchObject({ units: 1, detail: { looked: 1, failed: 0 } });
    expect(await profileOf(a)).toBeNull();
    // What a run writes late is found too.
    await putProfile(a);
    expect(await hour(24)).toMatchObject({ units: 1 });
    expect(await hour(25)).toMatchObject({ units: 0, detail: { looked: 1 } });
    expect(await hour(26)).toMatchObject({ units: 0, detail: { looked: 0 } });
  }, 60_000);

  // Google allows 30 days. The daily job of an open tenant leaves a row until day 29.
  it.each([
    ['one tenant is closed, after 5,000 others', 1, 2],
    ['5,000 tenants are closed at one moment', 5_000, 11],
  ])(
    'no row reaches day 30 when %s and one hourly run is missed',
    async (_, closing, hours) => {
      const at = (hour: number) => new Date(NOW.getTime() + hour * 3_600_000);
      const sorted = (count: number) => Array.from({ length: count }, () => newId()).sort();
      const others = sorted(5_000);
      const now = sorted(closing);
      const all = [
        ...others.map((id) => ({ id, at: at(-24 * 20).toISOString() })),
        ...now.map((id) => ({ id, at: at(1 / 60).toISOString() })),
      ];
      let hour = -30;
      const known = () => all.filter((one) => Date.parse(one.at) <= at(hour).getTime());
      const part = createBusinessProfiles({
        closed: async (after, limit) =>
          known()
            .map((one) => one.id)
            .sort()
            .filter((id) => after === null || id > after)
            .slice(0, limit),
        closing: async (after, limit) => {
          expect(limit).toBe(CLOSING_BATCH);
          const from = known().filter(
            (one) =>
              after === null ||
              Date.parse(one.at) > Date.parse(after.at) ||
              (Date.parse(one.at) === Date.parse(after.at) && one.id > after.id),
          );
          return from.slice(0, limit);
        },
      });
      const looked = new Map<string, number>();
      forget.mockImplementation(async (id) => {
        if (hour > 0 && !looked.has(id)) looked.set(id, hour);
        return false;
      });
      const ctx = walk();
      // Closed a minute after the run of hour 0; the run of hour 1 is missed.
      for (hour = -30; hour <= 40; hour += 1) {
        if (hour === 1) continue;
        await part({ ...ctx, now: at(hour) });
      }
      const last = Math.max(...now.map((id) => looked.get(id) ?? Number.POSITIVE_INFINITY));
      // Under a day after the closing: day 29 and these hours.
      expect(last).toBe(hours);
    },
    60_000,
  );
});
