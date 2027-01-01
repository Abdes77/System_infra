// The sign-out of the staff app: as the client's (packages/server/test/auth/sign-out-answer.test.ts),
// with the staff instance, whose session reaches every company.
import { withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientAddresses } from '../../../server/test/support/client-address.ts';
import { staffInstanceOf } from '../../src/auth/index.ts';
import { signInStaff, staffApp, staffAuthRequest, staffTestAuth } from '../../src/testing.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

const app = staffApp();
const freshAddress = clientAddresses('others');
const signOut = (cookie = '', address = freshAddress(), says: Record<string, string> = {}) => {
  const request = staffAuthRequest('POST /sign-out', {}, cookie);
  for (const [name, value] of Object.entries(says)) request.headers.set(name, value);
  request.headers.set('x-forwarded-for', address);
  return app.fetch(request);
};
const sessionsOf = async (staffId: string) =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query('select id from staff.session where user_id = $1::uuid', [staffId]),
    )
  ).length;

describe('the sign-out of the staff app', () => {
  it('ends the session whatever anybody at the same address asked for before', async () => {
    const staff = await signInStaff('owner');
    const address = freshAddress();
    const without = await Promise.all(Array.from({ length: 110 }, () => signOut('', address)));
    expect(new Set(without.map((res) => res.status))).toEqual(new Set([200]));
    expect((await signOut(staff.cookie, address)).status).toBe(200);
    expect(await sessionsOf(staff.staffId)).toBe(0);
    expect((await app.call('staff.me', undefined, staff.cookie)).status).toBe(401);
  });

  it('ends only the sign-in that the page names', async () => {
    const [first, next] = [await signInStaff('owner'), await signInStaff('owner')];
    const others: Record<string, string>[] = [
      { 'x-erp-sign-out-of': first.staffId },
      { 'x-erp-sign-out-of': next.staffId, 'x-erp-sign-out-asked-ago': '60000' },
    ];
    for (const says of others) {
      const res = await signOut(next.cookie, freshAddress(), says);
      expect([res.status, await res.json()]).toMatchObject([409, { code: 'ANOTHER_SESSION' }]);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
    expect((await app.call('staff.me', undefined, next.cookie)).status).toBe(200);
    const mine = { 'x-erp-sign-out-of': next.staffId };
    expect((await signOut(next.cookie, freshAddress(), mine)).status).toBe(200);
    expect(await sessionsOf(next.staffId)).toBe(0);
  });

  it('does not say it is done when the session could not be ended', async () => {
    const staff = await signInStaff('owner');
    const { internalAdapter } = await staffInstanceOf(staffTestAuth()).$context;
    vi.spyOn(internalAdapter, 'deleteSession').mockRejectedValue(new Error('no room'));
    const res = await signOut(staff.cookie).catch(() => new Response(null, { status: 500 }));
    expect(res.status).toBe(500);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect((await app.call('staff.me', undefined, staff.cookie)).status).toBe(200);
    vi.restoreAllMocks();
    expect((await signOut(staff.cookie)).status).toBe(200);
    expect(await sessionsOf(staff.staffId)).toBe(0);
  });
});
