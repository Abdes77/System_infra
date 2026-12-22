// Finding T05S14a F4 (step T05S14b): the staff instance's passkey registration takes no
// `createSession` field. The library would make a second staff session without the second-factor
// mark; the staff router refuses the field with 400 before the library, as the client instance
// does (`guardBodies`). Bad and good registrations come from the software authenticator of
// packages/server/test/auth/webauthn-fake.ts; nothing of the library is mocked.
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { SoftwareAuthenticator } from '../../../server/test/auth/webauthn-fake.ts';
import { staffAuthRouter, staffPasskeyOrigin, staffPasskeyRpId } from '../../src/auth/index.ts';
import { cookiesOf, signInStaff, staffAuthRequest, staffTestAuth } from '../../src/testing.ts';

const router = () => staffAuthRouter(staffTestAuth());

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

async function send(route: string, body: unknown, cookie: string) {
  const res = await router().fetch(staffAuthRequest(route, body, cookie));
  return { res, cookie: cookiesOf(res, cookie) };
}

const json = async (res: Response): Promise<Record<string, unknown>> => {
  const text = await res.clone().text();
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
};

const newKey = () =>
  new SoftwareAuthenticator({ origin: staffPasskeyOrigin(), rpID: staffPasskeyRpId() });

const passkeysOf = async (staffId: string) =>
  sql('select id from staff.passkey where user_id = $1::uuid', [staffId]);

const sessionsOf = async (staffId: string) =>
  (await sql('select id::text as id from staff.session where user_id = $1::uuid', [staffId])).map(
    (r) => String(r.id),
  );

/** A valid registration of `key` in the session of `cookie`, with `extra` fields in its body. */
async function register(cookie: string, key: SoftwareAuthenticator, extra: object = {}) {
  const options = await send('GET /passkey/generate-register-options', undefined, cookie);
  expect(options.res.status).toBe(200);
  const response = key.register((await json(options.res)) as never);
  return send(
    'POST /passkey/verify-registration',
    { response, name: 'laptop', ...extra },
    options.cookie,
  );
}

describe('a staff passkey registration with createSession (T05S14a F4)', () => {
  it('is refused with 400 before the library: no passkey is stored and no session is made', async () => {
    const staff = await signInStaff('owner');
    const before = await sessionsOf(staff.staffId);
    for (const value of [true, false]) {
      const { res } = await register(staff.cookie, newKey(), { createSession: value });
      expect(res.status).toBe(400);
      expect(await json(res)).toMatchObject({ code: 'create_session_not_allowed' });
      expect(res.headers.getSetCookie()).toEqual([]);
    }
    expect(await passkeysOf(staff.staffId)).toEqual([]);
    expect(await sessionsOf(staff.staffId)).toEqual(before);
  });

  it('control: the same registration without the field stores the passkey in the same session', async () => {
    const staff = await signInStaff('owner');
    const before = await sessionsOf(staff.staffId);
    const { res } = await register(staff.cookie, newKey());
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await passkeysOf(staff.staffId)).toHaveLength(1);
    expect(await sessionsOf(staff.staffId)).toEqual(before);
  });

  it('a body that is not a JSON object is left to the library, which refuses it', async () => {
    const staff = await signInStaff('owner');
    const res = await router().fetch(
      staffAuthRequest('POST /passkey/verify-registration', 'not json', staff.cookie),
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(await passkeysOf(staff.staffId)).toEqual([]);
  });
});
