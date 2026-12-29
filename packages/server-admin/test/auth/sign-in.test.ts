// Staff sign-in (R21): an email code followed by a mandatory authenticator-app code. A session
// counts only once the authenticator code was verified in it; before that every procedure of the
// staff contract answers 401. Wrong authenticator codes are refused and counted, and a staff user
// without an authenticator can reach nothing but enrolment.
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { ensureStaffUser, SEEDED_STAFF, totpCode, totpSecretOf } from '../../src/auth/index.ts';
import {
  cookiesOf,
  createStaffUser,
  signInStaff,
  signInWithEmailCode,
  staffApp,
  staffAuthRequest,
  staffTestAuth,
  verifyAuthenticatorCode,
} from '../../src/testing.ts';

const procedures = contractToJson(adminContract).procedures.map((p) => p.path);

/** A code that is not the current one (nor the ones next to it). */
const wrongCode = (secret: string): string => {
  const near = [-30_000, 0, 30_000].map((d) => totpCode(secret, Date.now() + d));
  for (let n = 0; ; n++) {
    const code = String(n).padStart(6, '0');
    if (!near.includes(code)) return code;
  }
};

async function everyProcedureRefused(cookie: string): Promise<string[]> {
  const app = staffApp();
  const open: string[] = [];
  for (const path of procedures) {
    const res = await app.call(path, {}, cookie);
    if (res.status !== 401) open.push(`${path} answered ${res.status}`);
  }
  return open;
}

const failedCount = async (staffId: string): Promise<number> => {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query('select failed_verification_count as n from staff.two_factor where user_id = $1', [
      staffId,
    ]),
  );
  return Number(rows[0]?.n ?? -1);
};

describe('staff sign-in', () => {
  it('needs both steps: the email code alone gives no session', async () => {
    const user = await createStaffUser('owner');
    const first = await signInWithEmailCode(user.email);
    expect(first.res.status).toBe(200);
    expect(first.body).toMatchObject({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    expect(first.cookie).not.toMatch(/session_token=/);
    expect(first.cookie).toMatch(/erp_admin\.two_factor=/);
    // Before the second factor every procedure of the contract is refused.
    expect(await everyProcedureRefused(first.cookie)).toEqual([]);
    const app = staffApp();
    const session = await app.fetch(staffAuthRequest('GET /get-session', undefined, first.cookie));
    expect(await session.json()).toBeNull();

    const second = await verifyAuthenticatorCode(totpCode(user.totpSecret as string), first.cookie);
    expect(second.res.status).toBe(200);
    expect(second.cookie).toMatch(/erp_admin\.session_token=/);
    const me = await app.call('staff.me', undefined, second.cookie);
    expect(me.status).toBe(200);
    expect(me.data).toMatchObject({ staffId: user.staffId, roleKey: 'owner' });
  });

  it('signInStaff gives a session of the role', async () => {
    const support = await signInStaff('support');
    const me = await staffApp().call('staff.me', undefined, support.cookie);
    expect(me).toMatchObject({
      status: 200,
      data: { staffId: support.staffId, roleKey: 'support' },
    });
  });

  it('refuses a wrong authenticator code and counts it', async () => {
    const user = await createStaffUser('owner');
    const secret = user.totpSecret as string;
    const first = await signInWithEmailCode(user.email);
    const wrong = await verifyAuthenticatorCode(wrongCode(secret), first.cookie);
    expect(wrong.res.status).toBe(401);
    expect(await wrong.res.json()).toMatchObject({ code: 'INVALID_CODE' });
    expect(wrong.cookie).not.toMatch(/session_token=/);
    expect(await failedCount(user.staffId)).toBe(1);
    expect(await everyProcedureRefused(wrong.cookie)).toEqual([]);
    // The right code still works within the challenge, and success clears the count.
    const right = await verifyAuthenticatorCode(totpCode(secret), first.cookie);
    expect(right.res.status).toBe(200);
    expect(await failedCount(user.staffId)).toBe(0);
  });

  it('spends the challenge after five wrong codes', async () => {
    const user = await createStaffUser('owner');
    const secret = user.totpSecret as string;
    const first = await signInWithEmailCode(user.email);
    for (let i = 0; i < 5; i++) {
      expect((await verifyAuthenticatorCode(wrongCode(secret), first.cookie)).res.status).toBe(401);
    }
    expect(await failedCount(user.staffId)).toBe(5);
    const late = await verifyAuthenticatorCode(totpCode(secret), first.cookie);
    expect(late.res.status).not.toBe(200);
    expect(late.cookie).not.toMatch(/session_token=/);
  });

  it('refuses to trust a device', async () => {
    const user = await createStaffUser('owner');
    const first = await signInWithEmailCode(user.email);
    const app = staffApp();
    const res = await app.fetch(
      staffAuthRequest(
        'POST /two-factor/verify-totp',
        { code: totpCode(user.totpSecret as string), trustDevice: true },
        first.cookie,
      ),
    );
    expect(res.status).toBe(400);
    expect(cookiesOf(res)).not.toMatch(/session_token=/);
  });
});

describe('the seeded staff users', () => {
  it('owner@staff.test and support@staff.test sign in with their known test secrets', async () => {
    expect(SEEDED_STAFF.map((s) => [s.email, s.roleKey])).toEqual([
      ['owner@staff.test', 'owner'],
      ['support@staff.test', 'support'],
    ]);
    for (const staff of SEEDED_STAFF) {
      const id = await ensureStaffUser(staff, staffTestAuth());
      // Running it again changes nothing.
      expect(await ensureStaffUser(staff, staffTestAuth())).toBe(id);
      const first = await signInWithEmailCode(staff.email);
      expect(first.body).toMatchObject({ twoFactorRedirect: true });
      const second = await verifyAuthenticatorCode(
        totpCode(staff.totpSecret as string),
        first.cookie,
      );
      expect(second.res.status).toBe(200);
      const me = await staffApp().call('staff.me', undefined, second.cookie);
      expect(me).toMatchObject({ status: 200, data: { staffId: id, roleKey: staff.roleKey } });
    }
  });
});

describe('a staff user without an authenticator', () => {
  it('reaches nothing but enrolment, and is signed in once enrolled', async () => {
    const user = await createStaffUser('owner', { enrolled: false });
    const first = await signInWithEmailCode(user.email);
    expect(first.res.status).toBe(200);
    expect(first.body.twoFactorRedirect).toBeUndefined();
    expect(first.cookie).toMatch(/erp_admin\.session_token=/);
    expect(await everyProcedureRefused(first.cookie)).toEqual([]);

    const app = staffApp();
    const enable = await app.fetch(
      staffAuthRequest('POST /two-factor/enable', { method: 'totp' }, first.cookie),
    );
    expect(enable.status).toBe(200);
    const { totpURI } = (await enable.json()) as { totpURI: string };
    const secret = totpSecretOf(totpURI);
    // Enrolment is not finished until a code is given: still nothing.
    expect(await everyProcedureRefused(first.cookie)).toEqual([]);

    const done = await verifyAuthenticatorCode(totpCode(secret), first.cookie);
    expect(done.res.status).toBe(200);
    const me = await app.call('staff.me', undefined, done.cookie);
    expect(me).toMatchObject({ status: 200, data: { staffId: user.staffId } });

    // From now on the email code alone is not enough.
    const again = await signInWithEmailCode(user.email);
    expect(again.body).toMatchObject({ twoFactorRedirect: true });
  });

  it('a session from before enrolment stays worthless after it', async () => {
    const user = await createStaffUser('owner', { enrolled: false });
    const older = await signInWithEmailCode(user.email);
    const newer = await signInWithEmailCode(user.email);
    const app = staffApp();
    const enable = await app.fetch(
      staffAuthRequest('POST /two-factor/enable', { method: 'totp' }, newer.cookie),
    );
    const secret = totpSecretOf(((await enable.json()) as { totpURI: string }).totpURI);
    expect((await verifyAuthenticatorCode(totpCode(secret), newer.cookie)).res.status).toBe(200);
    expect(await everyProcedureRefused(older.cookie)).toEqual([]);
    // Nor can it pass the second factor now: that happens at sign-in only.
    const late = await verifyAuthenticatorCode(totpCode(secret), older.cookie);
    expect(late.res.status).toBe(403);
    expect(await everyProcedureRefused(late.cookie)).toEqual([]);
  });

  it('a wrong code is refused in the same way for a staff address and for an unknown one', async () => {
    const user = await createStaffUser('owner');
    const unknown = `nobody.${Date.now()}@staff.test`;
    const app = staffApp();
    const answer = async (email: string) => {
      const res = await app.fetch(
        staffAuthRequest('POST /sign-in/email-otp', { email, otp: 'wrong0' }),
      );
      return `${res.status} ${await res.text()}`;
    };
    for (const email of [user.email, unknown]) {
      const send = staffAuthRequest('POST /email-otp/send-verification-otp', {
        email,
        type: 'sign-in',
      });
      expect((await app.fetch(send)).status).toBe(200);
    }
    // Three tries, the fourth that spends the code, and one after it.
    for (let i = 0; i < 5; i += 1) {
      const known = await answer(user.email);
      expect(known, `try ${i + 1}`).toBe(await answer(unknown));
      expect(known).toMatch(/^400 .*INVALID_OTP/);
    }
  });

  it('cannot sign up: an unknown address gets no session', async () => {
    const email = `nobody.${Date.now()}@staff.test`;
    const app = staffApp();
    await app.fetch(
      staffAuthRequest('POST /email-otp/send-verification-otp', { email, type: 'sign-in' }),
    );
    const res = await app.fetch(
      staffAuthRequest('POST /sign-in/email-otp', { email, otp: '000000' }),
    );
    expect(res.status).not.toBe(200);
    expect(cookiesOf(res)).not.toMatch(/session_token=/);
  });
});
