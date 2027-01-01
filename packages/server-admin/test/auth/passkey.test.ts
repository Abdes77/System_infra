// Staff passkeys (docs/design/part-05.md 2.14 and 4.7; step T05S10). A staff member adds a passkey
// in a marked session (one that passed the authenticator code) signed in no more than 15 minutes
// ago, and then signs in with it instead of the emailed code and the authenticator: the session it
// creates is marked as second-factor verified and the admin API accepts it. The four passkey routes
// that work inside a session answer 401 before the library without a marked session; adding or
// removing a passkey in an older session is refused. Bad responses come from the software
// authenticator of packages/server/test/auth/webauthn-fake.ts; nothing of the library is mocked.
// The staff row of the takeover matrix (design 5.4) is here, under the title convention of
// packages/server/test/auth/signin-takeover.test.ts: `takeover: <group>: <row>`.
import { withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  type CeremonyOverrides,
  SoftwareAuthenticator,
} from '../../../server/test/auth/webauthn-fake.ts';
import {
  STAFF_PASSKEY_SESSION_ROUTES,
  secondFactorKey,
  staffAuthRouter,
  staffPasskeyOrigin,
  staffPasskeyRpId,
} from '../../src/auth/index.ts';
import {
  cookiesOf,
  createStaffUser,
  type StaffTestSession,
  signInStaff,
  signInWithEmailCode,
  staffApp,
  staffAuthRequest,
  staffTestAuth,
} from '../../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const router = () => staffAuthRouter(staffTestAuth());
const app = staffApp();

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** A request through the staff router; returns the answer and the cookies after it. */
async function send(route: string, body: unknown, cookie: string) {
  const res = await router().fetch(staffAuthRequest(route, body, cookie));
  return { res, cookie: cookiesOf(res, cookie) };
}

const json = async (res: Response): Promise<Record<string, unknown>> => {
  const text = await res.clone().text();
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
};

/** A passkey on a software authenticator for the admin origin and relying party. */
const newKey = (options: { userVerified?: boolean; counter?: number } = {}) =>
  new SoftwareAuthenticator({ origin: staffPasskeyOrigin(), rpID: staffPasskeyRpId(), ...options });

/** Registers `key` in the session of `cookie`; `options` is null when the options were refused. */
async function register(cookie: string, key: SoftwareAuthenticator, o: CeremonyOverrides = {}) {
  const options = await send('GET /passkey/generate-register-options', undefined, cookie);
  if (options.res.status !== 200) return { options: options.res, verified: null };
  const verified = await send(
    'POST /passkey/verify-registration',
    { response: key.register((await json(options.res)) as never, o), name: 'laptop' },
    options.cookie,
  );
  return { options: options.res, verified: verified.res };
}

/** Signs in with `key` from a browser without a session; the answer and its cookies. */
async function signInWithPasskey(key: SoftwareAuthenticator, o: CeremonyOverrides = {}) {
  const start = await send('GET /passkey/generate-authenticate-options', undefined, '');
  expect(start.res.status).toBe(200);
  const response = key.authenticate((await json(start.res)) as never, o);
  return send('POST /passkey/verify-authentication', { response }, start.cookie);
}

const passkeysOf = async (staffId: string) =>
  (
    await sql(
      `select id::text as id, credential_id, counter::int as counter, name
         from staff.passkey where user_id = $1::uuid order by created_at, id`,
      [staffId],
    )
  ).map((r) => ({
    id: String(r.id),
    credentialId: String(r.credential_id),
    counter: Number(r.counter),
    name: r.name as string | null,
  }));

const sessionsOf = async (staffId: string) =>
  (await sql('select id::text as id from staff.session where user_id = $1::uuid', [staffId])).map(
    (r) => String(r.id),
  );

const marked = async (sessionId: string): Promise<boolean> =>
  (
    await sql('select 1 from staff.verification where identifier = $1', [
      secondFactorKey(sessionId),
    ])
  ).length > 0;

/** Moves the sign-in of every session of the staff member `minutes` into the past. */
const ageSessions = (staffId: string, minutes: number) =>
  sql(
    `update staff.session set created_at = created_at - make_interval(mins => $2)
      where user_id = $1::uuid`,
    [staffId, minutes],
  );

/** A staff member signed in with both steps, with `key` registered in that session. */
async function staffWithPasskey(key = newKey()): Promise<StaffTestSession> {
  const staff = await signInStaff('owner');
  const { verified } = await register(staff.cookie, key);
  expect(verified?.status).toBe(200);
  return staff;
}

describe('staff passkeys', () => {
  it('a passkey added in a fresh marked session signs in to a marked session the admin API accepts', async () => {
    const staff = await signInStaff('owner');
    const key = newKey();
    const { options, verified } = await register(staff.cookie, key);
    expect(options.status).toBe(200);
    const optionsBody = await json(options);
    expect(optionsBody.rp).toMatchObject({ id: staffPasskeyRpId(), name: 'ERP admin' });
    expect(optionsBody.authenticatorSelection).toMatchObject({
      residentKey: 'required',
      userVerification: 'required',
    });
    expect(verified?.status, await verified?.clone().text()).toBe(200);
    // Stored in staff.passkey under the column credential_id (the adapter's field mapping).
    const stored = await passkeysOf(staff.staffId);
    expect(stored).toMatchObject([{ credentialId: key.credentialId, name: 'laptop' }]);

    // Listed back under the library's own field name.
    const list = await send('GET /passkey/list-user-passkeys', undefined, staff.cookie);
    expect(list.res.status).toBe(200);
    expect(
      ((await list.res.json()) as { credentialID: string }[]).map((p) => p.credentialID),
    ).toEqual([key.credentialId]);

    // A browser without any session signs in with the passkey alone.
    const before = await sessionsOf(staff.staffId);
    const signedIn = await signInWithPasskey(key);
    expect(signedIn.res.status, await signedIn.res.clone().text()).toBe(200);
    expect(signedIn.cookie).toMatch(/erp_admin\.session_token=/);
    const sessionId = String(
      ((await json(signedIn.res)) as { session?: { id?: string } }).session?.id ?? '',
    );
    const created = (await sessionsOf(staff.staffId)).filter((id) => !before.includes(id));
    expect(created).toHaveLength(1);
    expect(created).toEqual([sessionId]);
    expect(await marked(created[0] as string)).toBe(true);
    const me = await app.call('staff.me', undefined, signedIn.cookie);
    expect(me).toMatchObject({ status: 200, data: { staffId: staff.staffId, roleKey: 'owner' } });
    // The counter moved on.
    expect((await passkeysOf(staff.staffId))[0]?.counter).toBe(key.counter);
  });

  it('the emailed code plus authenticator path is unchanged for a staff member with a passkey', async () => {
    const key = newKey();
    const staff = await staffWithPasskey(key);
    const first = await signInWithEmailCode(staff.email);
    expect(first.body).toMatchObject({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    expect(first.cookie).not.toMatch(/session_token=/);
  });

  it('signs in without an authenticator too, also when the time to enrol one is over', async () => {
    const key = newKey();
    const staff = await staffWithPasskey(key);
    // What `pnpm staff:owner` leaves of an account that has a passkey, some days later.
    await sql('delete from staff.two_factor where user_id = $1::uuid', [staff.staffId]);
    await sql(
      `update staff."user" set two_factor_enabled = false, enrol_until = now() - interval '1 day'
        where id = $1::uuid`,
      [staff.staffId],
    );
    expect((await signInWithEmailCode(staff.email)).res.status).toBe(403);
    const signedIn = await signInWithPasskey(key);
    expect(signedIn.res.status).toBe(200);
    expect((await app.call('staff.me', undefined, signedIn.cookie)).status).toBe(200);
    await sql('update staff."user" set banned = true where id = $1::uuid', [staff.staffId]);
  });

  it('removes a passkey in a fresh marked session; it no longer signs in', async () => {
    const key = newKey();
    const staff = await staffWithPasskey(key);
    const [row] = await passkeysOf(staff.staffId);
    const removed = await send('POST /passkey/delete-passkey', { id: row?.id }, staff.cookie);
    expect(removed.res.status).toBe(200);
    expect(await passkeysOf(staff.staffId)).toEqual([]);
    const before = await sessionsOf(staff.staffId);
    const signedIn = await signInWithPasskey(key);
    expect(signedIn.res.status).not.toBe(200);
    expect(signedIn.cookie).not.toMatch(/session_token=/);
    expect(await sessionsOf(staff.staffId)).toEqual(before);
  });

  it("cannot remove another staff member's passkey", async () => {
    const owner = await staffWithPasskey();
    const [row] = await passkeysOf(owner.staffId);
    const other = await signInStaff('owner');
    const res = await send('POST /passkey/delete-passkey', { id: row?.id }, other.cookie);
    expect(res.res.status).not.toBe(200);
    expect(await passkeysOf(owner.staffId)).toHaveLength(1);
  });
});

describe('the freshness of adding and removing', () => {
  it('a marked session older than 15 minutes may list but not add or remove a passkey', async () => {
    const key = newKey();
    const staff = await staffWithPasskey(key);
    // Options taken while fresh, answered after the session aged.
    const options = await send('GET /passkey/generate-register-options', undefined, staff.cookie);
    expect(options.res.status).toBe(200);
    await ageSessions(staff.staffId, 16);

    const late = await send('GET /passkey/generate-register-options', undefined, staff.cookie);
    expect(late.res.status).toBe(403);
    expect(await json(late.res)).toMatchObject({ code: 'SIGNIN_REQUIRED', reason: 'fresh' });
    const second = newKey();
    const verify = await send(
      'POST /passkey/verify-registration',
      { response: second.register((await json(options.res)) as never), name: 'late' },
      options.cookie,
    );
    expect(verify.res.status).toBe(403);
    const [row] = await passkeysOf(staff.staffId);
    const remove = await send('POST /passkey/delete-passkey', { id: row?.id }, staff.cookie);
    expect(remove.res.status).toBe(403);
    expect((await passkeysOf(staff.staffId)).map((p) => p.credentialId)).toEqual([
      key.credentialId,
    ]);

    // Listing needs only the mark; the session itself is still accepted by the admin API.
    const list = await send('GET /passkey/list-user-passkeys', undefined, staff.cookie);
    expect(list.res.status).toBe(200);
    expect((await app.call('staff.me', undefined, staff.cookie)).status).toBe(200);
  });

  it('a session of 14 minutes may still add one', async () => {
    const staff = await signInStaff('owner');
    await ageSessions(staff.staffId, 14);
    const { verified } = await register(staff.cookie, newKey());
    expect(verified?.status).toBe(200);
  });
});

describe('bad passkey responses (software authenticator)', () => {
  const refusedRegistration = async (o: CeremonyOverrides, key = newKey()) => {
    const staff = await signInStaff('owner');
    const { verified } = await register(staff.cookie, key, o);
    expect(verified?.status, JSON.stringify(o)).toBe(400);
    expect(await json(verified as Response)).toMatchObject({
      code: 'FAILED_TO_VERIFY_REGISTRATION',
    });
    expect(await passkeysOf(staff.staffId)).toEqual([]);
  };

  it('registration without user verification, for another origin or rpID, or another challenge is refused', async () => {
    await refusedRegistration({ userVerified: false });
    await refusedRegistration({ origin: 'https://app.erp.test' });
    await refusedRegistration({ rpID: 'app.erp.test' });
    await refusedRegistration({ challenge: 'bm90LXRoZS1jaGFsbGVuZ2U' });
  });

  it('a sign-in without user verification, for another origin or rpID, with a broken signature or a counter that went back gets no session and no mark', async () => {
    const key = newKey({ counter: 5 });
    const staff = await staffWithPasskey(key);
    const before = await sessionsOf(staff.staffId);
    const bad: CeremonyOverrides[] = [
      { userVerified: false },
      { origin: 'https://app.erp.test' },
      { rpID: 'app.erp.test' },
      { breakSignature: true },
      { counter: 3 },
    ];
    for (const o of bad) {
      const res = await signInWithPasskey(key, o);
      expect([400, 401], JSON.stringify(o)).toContain(res.res.status);
      expect(await json(res.res), JSON.stringify(o)).toMatchObject({
        code: 'AUTHENTICATION_FAILED',
      });
      expect(res.cookie, JSON.stringify(o)).not.toMatch(/session_token=/);
    }
    expect(await sessionsOf(staff.staffId)).toEqual(before);
    // The good answer still works.
    expect((await signInWithPasskey(key)).res.status).toBe(200);
  });
});

describe('the staff takeover row (design 5.4)', () => {
  it('takeover: staff: an unmarked session cannot reach the four passkey routes', async () => {
    const auth = staffTestAuth();
    const handler = vi.spyOn(auth, 'handler');
    const key = newKey();

    // 1. The email-code session of a staff member who has not enrolled an authenticator yet.
    const enrolling = await createStaffUser('owner', { enrolled: false });
    const first = await signInWithEmailCode(enrolling.email);
    expect(first.cookie).toMatch(/erp_admin\.session_token=/);
    // 2. A session whose mark is gone (a session of a staff member who has a passkey).
    const holder = await staffWithPasskey();
    const [held] = await passkeysOf(holder.staffId);
    await sql('delete from staff.verification where identifier = any($1::text[])', [
      (await sessionsOf(holder.staffId)).map(secondFactorKey),
    ]);

    handler.mockClear();
    for (const session of [first.cookie, holder.cookie]) {
      const bodies: Record<string, unknown> = {
        'POST /passkey/verify-registration': {
          response: key.register({
            challenge: 'Y2hhbGxlbmdl',
            rp: { id: staffPasskeyRpId(), name: 'ERP admin' },
            user: { id: 'dXNlcg', name: 'x', displayName: 'x' },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          }),
          name: 'stolen',
        },
        'POST /passkey/delete-passkey': { id: held?.id },
      };
      for (const route of STAFF_PASSKEY_SESSION_ROUTES) {
        const res = await send(route, bodies[route], session);
        expect(res.res.status, route).toBe(401);
        expect(await json(res.res), route).toMatchObject({ code: 'SECOND_FACTOR_REQUIRED' });
      }
    }
    expect(handler).not.toHaveBeenCalled();
    handler.mockRestore();
    expect(await passkeysOf(enrolling.staffId)).toEqual([]);
    expect(await passkeysOf(holder.staffId)).toHaveLength(1);
    // Neither session became one the admin API accepts.
    expect((await app.call('staff.me', undefined, first.cookie)).status).toBe(401);
    expect((await app.call('staff.me', undefined, holder.cookie)).status).toBe(401);
  });
});
