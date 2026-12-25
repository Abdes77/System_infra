// `tenants.close` deletes what was read of the tenant's Google Business Profile (Q41.2304 point 3):
// before the status, and once more after it. The calls are the real ones; a test puts something in
// front of one of them. Tenant B, open, has the same location: its row stays byte for byte.

import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { forgetBusinessProfile } from '@erp/server/advertising/business-profile';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBusinessProfiles } from '../../src/lifecycle/business-profiles.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  forgottenOf,
  profileOf,
  putProfile,
  tenantWithProfile,
  WORD,
} from '../lifecycle/business-profile-support.ts';

type Forget = typeof forgetBusinessProfile;
vi.mock('@erp/server/advertising/business-profile', async (original) => {
  const real = await original<{ forgetBusinessProfile: Forget }>();
  return { ...real, forgetBusinessProfile: vi.fn(real.forgetBusinessProfile) };
});
const forget = vi.mocked(forgetBusinessProfile);
let real: Forget;

const app = staffApp();
let owner: StaffTestSession;
/** The tenant that is closed, and one that stays open. */
let a: string;
let b: string;
let ofB: string | null;

const close = (tenantId = a) => app.call('tenants.close', { tenantId }, owner.cookie);
const statusOf = async (tenantId: string): Promise<string> =>
  withConn('migrator', 'platform', async (c) => {
    const [row] = await c.query('select status from platform.tenants where id = $1::uuid', [
      tenantId,
    ]);
    return String(row?.status);
  });
const staffRows = (tenantId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('select action from platform.staff_audit where target = $1', [`tenant:${tenantId}`]),
  );

beforeAll(async () => {
  real = (
    await vi.importActual<{ forgetBusinessProfile: Forget }>(
      '@erp/server/advertising/business-profile',
    )
  ).forgetBusinessProfile;
  owner = await signInStaff('owner');
  b = await tenantWithProfile();
  ofB = await profileOf(b);
}, 60_000);

beforeEach(async () => {
  a = await tenantWithProfile();
  forget.mockReset();
  forget.mockImplementation(real);
});

afterEach(async () => {
  vi.restoreAllMocks();
  expect(await profileOf(b)).toEqual(ofB);
});

describe('tenants.close', () => {
  it('deletes the row, with one audit row for the staff, and can be called twice', async () => {
    const res = await close();
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ id: a, status: 'closed' });
    expect(await profileOf(a)).toBeNull();
    expect(await staffRows(a)).toEqual([{ action: 'tenants.close' }]);
    // The tenant's own audit row counts, says who did it and holds no word.
    const audit = [{ all: true, rows: { ads_business_profiles: 1 } }];
    expect(await forgottenOf(a)).toEqual(audit);
    expect(forget.mock.calls.map(([, actor]) => actor)).toEqual([
      { userId: null, staffId: owner.staffId, requestId: expect.any(String) },
      { userId: null, staffId: owner.staffId, requestId: expect.any(String) },
    ]);

    expect((await close()).status).toBe(200);
    expect(await statusOf(a)).toBe('closed');
    expect(await forgottenOf(a)).toEqual(audit);
  });

  it('deletes a row that is written between the two calls', async () => {
    const seen: string[] = [];
    forget.mockImplementation(async (...args) => {
      seen.push(await statusOf(a));
      if (seen.length === 2) {
        expect(await profileOf(a)).toBeNull();
        await putProfile(a);
      }
      return real(...args);
    });
    expect((await close()).status).toBe(200);
    expect(seen).toEqual(['active', 'closed']);
    expect(await profileOf(a)).toBeNull();
  });

  it('closes although the second call fails, and the hourly part deletes what is left', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => {
      lines.push(args.join(' '));
    });
    let calls = 0;
    forget.mockImplementation(async (...args) => {
      calls += 1;
      if (calls !== 2) return real(...args);
      await putProfile(a);
      throw Object.assign(new Error(`Failing row contains ${WORD}`), { code: '08006' });
    });
    expect((await close()).status).toBe(200);
    expect(await statusOf(a)).toBe('closed');
    expect(await profileOf(a)).not.toBeNull();
    // The line names the tenant and the code, and nothing of the error's text.
    expect(lines.filter((line) => line.includes('business_profile_left'))).toEqual([
      `tenants.close: business_profile_left ${JSON.stringify({ tenantId: a, code: '08006' })}`,
    ]);
    expect(lines.join('\n')).not.toContain(WORD);

    const report = await createBusinessProfiles()({
      now: new Date(),
      left: () => 60_000,
      cursorPrefix: `test-${a}`,
      tenantIds: [a, b],
    });
    expect(report).toMatchObject({ units: 1, detail: { looked: 1, forgotten: 1, failed: 0 } });
    expect(await profileOf(a)).toBeNull();
  });

  it('leaves the tenant open when the first call fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const before = await profileOf(a);
    forget.mockRejectedValueOnce(new Error('the database is away'));
    expect((await close()).status).toBe(500);
    expect(forget).toHaveBeenCalledTimes(1);
    expect(await statusOf(a)).toBe('active');
    expect(await profileOf(a)).toEqual(before);
    // Tried again, it closes.
    expect((await close()).status).toBe(200);
    expect(await profileOf(a)).toBeNull();
  });

  it('answers NOT_FOUND for an unknown tenant and VALIDATION for no id', async () => {
    const unknown = newId();
    const res = await close(unknown);
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.data)).toContain('NOT_FOUND');
    expect(await staffRows(unknown)).toEqual([]);
    forget.mockClear();
    expect((await close('x')).status).toBe(422);
    expect(forget).not.toHaveBeenCalled();
  });
});
