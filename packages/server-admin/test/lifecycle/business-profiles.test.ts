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
  type ClosedTenants,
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
const placeOf = async (ctx: LifecyclePartContext) =>
  withConn('migrator', 'platform', async (c) => {
    const [found] = await c.query('select cursor from platform.job_cursors where name = $1', [
      businessProfilesCursor(ctx.cursorPrefix),
    ]);
    return JSON.parse(String(found?.cursor)).after;
  });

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
    const part = createBusinessProfiles({ closed });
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
    const times = [5_000, 1_000, 999];
    const ctx = walk(ids, () => times.shift() ?? 0);
    expect(await businessProfiles(ctx)).toEqual({
      ran: true,
      units: 1,
      detail: { looked: 2, forgotten: 1, gone: 0, failed: 1, stopped: 'budget' },
    });
    expect(await placeOf(ctx)).toBe(second);
    expect(await profileOf(third)).not.toBeNull();
    // No time at all: the place stays.
    expect(await businessProfiles(ctx)).toMatchObject({ units: 0, detail: { looked: 0 } });
    expect(await placeOf(ctx)).toBe(second);

    const later = { ...ctx, left: () => 60_000 };
    expect(await businessProfiles(later)).toMatchObject({ units: 1, detail: { looked: 1 } });
    expect(await profileOf(third)).toBeNull();
    expect(await placeOf(ctx)).toBeNull();
    // The next round comes to the one that failed.
    forget.mockImplementation(real);
    expect(await businessProfiles(later)).toMatchObject({ units: 1, detail: { looked: 3 } });
    expect(await profileOf(first)).toBeNull();
  }, 60_000);
});
