// Staff sessions last 12 hours from sign-in and are never extended (R21). Time passes for one
// session by moving its timestamps back in the database: faking the clock of the process would
// make the library sweep the codes of other tests as expired.
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { STAFF_SESSION_SECONDS } from '../../src/auth/index.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';

/** Moves every session of a staff user `hours` into the past; `expiry` false keeps expires_at. */
async function age(staffId: string, hours: number, expiry = true): Promise<void> {
  const shift = `${hours} hours`;
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `update staff.session set created_at = created_at - $2::interval,
         updated_at = updated_at - $2::interval
         ${expiry ? ', expires_at = expires_at - $2::interval' : ''}
       where user_id = $1`,
      [staffId, shift],
    );
  });
}

const sessionRows = (staffId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `select extract(epoch from expires_at - created_at)::int as seconds
         from staff.session where user_id = $1`,
      [staffId],
    ),
  );

describe('a staff session', () => {
  it('lasts twelve hours from sign-in', async () => {
    expect(STAFF_SESSION_SECONDS).toBe(12 * 60 * 60);
    const owner = await signInStaff('owner');
    const rows = await sessionRows(owner.staffId);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]?.seconds)).toBeGreaterThan(STAFF_SESSION_SECONDS - 5);
    expect(Number(rows[0]?.seconds)).toBeLessThanOrEqual(STAFF_SESSION_SECONDS + 5);
  });

  it('is accepted within twelve hours and not extended by use', async () => {
    const owner = await signInStaff('owner');
    const app = staffApp();
    await age(owner.staffId, 11);
    for (let i = 0; i < 3; i++) {
      expect((await app.call('staff.me', undefined, owner.cookie)).status).toBe(200);
    }
    const rows = await sessionRows(owner.staffId);
    expect(Number(rows[0]?.seconds)).toBeLessThanOrEqual(STAFF_SESSION_SECONDS + 5);
    await age(owner.staffId, 1.02);
    expect((await app.call('staff.me', undefined, owner.cookie)).status).toBe(401);
  });

  it('is refused twelve hours after sign-in even if its expiry was moved', async () => {
    const owner = await signInStaff('support');
    const app = staffApp();
    expect((await app.call('staff.me', undefined, owner.cookie)).status).toBe(200);
    await age(owner.staffId, 12.02, false);
    expect((await app.call('staff.me', undefined, owner.cookie)).status).toBe(401);
  });
});
