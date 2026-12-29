// `SERVICE_UNAVAILABLE` in the staff API (docs/design/part-31.md 2.10), the client API's answer:
// a connection failure of the database inside a staff procedure (`staffRoles.list` reads
// `staff.roles`) and in the gate before it (the role's permissions are read from the table) is a
// 503 with `{ retryAfterSeconds: 60 }` and `Retry-After: 60`. The staff role's platform URL names
// a closed port, so the failures are the driver's own ECONNREFUSED. The staff sign-in library
// answers a lost connection itself; its cases use the relay of the client API's file, which ends the
// connection with 57P01 at the first statement on a table of schema `staff` (TS7AS11a).
import { createServer } from 'node:net';
import { dbUrlEnv } from '@erp/db/testing';
import {
  adminTestApp,
  createStaffUser,
  signInStaff,
  signInWithEmailCode,
  staffApp,
  staffAuthRequest,
  staffCode,
  staffTestAuth,
} from '@erp/server-admin/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  type FencingRelay,
  fencingRelay,
} from '../../../server/test/request-path/fencing-relay.ts';
import { staffAuthRouter, totpCode } from '../../src/auth/index.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Points the staff role's platform URL at a local port nothing listens on. */
async function refuseStaffDatabase(): Promise<void> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const env = dbUrlEnv('platform', { url: `postgres://erp_admin:x@127.0.0.1:${port}/x` }, 'admin');
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

const quiet = { reportError: () => {} };

async function expectUnavailable(res: Response): Promise<void> {
  const text = await res.text();
  expect(res.status, text).toBe(503);
  expect(res.headers.get('retry-after')).toBe('60');
  expect((JSON.parse(text) as { json: unknown }).json).toEqual({
    defined: true,
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
    message: 'Service briefly unavailable',
    data: { retryAfterSeconds: 60 },
  });
  expect(text).not.toMatch(/postgres|127\.0\.0\.1|ECONN/i);
}

const call = (app: ReturnType<typeof adminTestApp>, path: string): Promise<Response> =>
  app.fetch(
    new Request(`https://admin.erp.test/api/rpc/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );

describe('SERVICE_UNAVAILABLE in the staff API', () => {
  it('a staff procedure that cannot reach the database', async () => {
    const app = adminTestApp({
      ...quiet,
      session: { staffId: 'staff-svc', roleKey: 'svc', secondFactor: true },
      rolePermissions: () => ['staff.manage'],
    });
    expect((await call(app, 'staffRoles/list')).status).toBe(200);
    await refuseStaffDatabase();
    await expectUnavailable(await call(app, 'staffRoles/list'));
  });

  it('the gate that cannot read the role of the session', async () => {
    await refuseStaffDatabase();
    // A role key no earlier request cached: the gate reads `staff.roles`.
    const roleKey = `svc-${crypto.randomUUID()}`;
    const app = adminTestApp({
      ...quiet,
      session: { staffId: 'staff-svc', roleKey, secondFactor: true },
    });
    await expectUnavailable(await call(app, 'staffRoles/list'));
  });
});

describe('SERVICE_UNAVAILABLE when the staff sign-in library loses the database (TS7AS11a)', () => {
  const relays: FencingRelay[] = [];
  afterAll(async () => {
    for (const relay of relays) await relay.stop();
  });

  /** From now on the statements `fenced` names lose their connection. */
  async function fence(fenced = (text: string) => text.includes('"staff".')) {
    const relay = await fencingRelay('admin', fenced);
    relays.push(relay);
    for (const [name, value] of Object.entries(relay.env)) vi.stubEnv(name, value);
    return relay;
  }

  /** Sends `request` through the app; 503 with the driver's error reported once. */
  async function expectFenced(request: Request, fenced?: (text: string) => boolean): Promise<void> {
    const relay = await fence(fenced);
    const reported: { code?: string }[] = [];
    const app = staffApp({ reportError: (error) => void reported.push(error as never) });
    const res = await app.fetch(request);
    expect(res.headers.getSetCookie()).toEqual([]);
    await expectUnavailable(res);
    expect(relay.ended()).toBeGreaterThan(0);
    expect(reported.map((e) => e.code)).toEqual(['57P01']);
    vi.unstubAllEnvs();
  }

  it('the two steps of the sign-in, which then still work with the same codes', async () => {
    const user = await createStaffUser('owner');
    const send = { email: user.email, type: 'sign-in' };
    await expectFenced(staffAuthRequest('POST /email-otp/send-verification-otp', send));

    const router = staffAuthRouter(staffTestAuth());
    expect(
      (await router.fetch(staffAuthRequest('POST /email-otp/send-verification-otp', send))).status,
    ).toBe(200);
    const code = { email: user.email, otp: staffCode(user.email) };
    await expectFenced(staffAuthRequest('POST /sign-in/email-otp', code));
    expect((await router.fetch(staffAuthRequest('POST /sign-in/email-otp', code))).status).toBe(
      200,
    );

    const { cookie } = await signInWithEmailCode(user.email);
    const totp = { code: totpCode(user.totpSecret as string) };
    await expectFenced(staffAuthRequest('POST /two-factor/verify-totp', totp, cookie));
    expect(
      (await router.fetch(staffAuthRequest('POST /two-factor/verify-totp', totp, cookie))).status,
    ).toBe(200);
  });

  it('a call with a session, the session itself, enrolment and sign-out', async () => {
    const { cookie, staffId } = await signInStaff('owner');
    await expectFenced(
      new Request('https://admin.erp.test/api/rpc/staff/me', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: '{}',
      }),
    );
    await expectFenced(staffAuthRequest('GET /get-session', undefined, cookie));
    // The library reads a session it lost as "no session" here, and answers 401 by itself.
    await expectFenced(staffAuthRequest('POST /two-factor/enable', {}, cookie));
    await expectFenced(staffAuthRequest('POST /sign-out', {}, cookie));
    // The session was not deleted, and the sign-out works once the database is back.
    const me = await staffApp().call('staff.me', undefined, cookie);
    expect(me).toMatchObject({ status: 200, data: { staffId } });
    expect((await staffApp().fetch(staffAuthRequest('POST /sign-out', {}, cookie))).status).toBe(
      200,
    );
    expect((await staffApp().call('staff.me', undefined, cookie)).status).toBe(401);
  });

  it('the passkey routes of part 5 (merge of main)', async () => {
    const asking = () => staffAuthRequest('GET /passkey/generate-authenticate-options');
    await expectFenced(asking());
    const asked = await staffApp(quiet).fetch(asking());
    expect(asked.status).toBe(200);
    const challenge = asked.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    // The library takes the challenge in a transaction, which cannot begin.
    await expectFenced(
      staffAuthRequest('POST /passkey/verify-authentication', { response: { id: 'x' } }, challenge),
      (text) => /\bbegin\b/i.test(text),
    );
    const { cookie } = await signInStaff('owner');
    for (const [route, body] of [
      ['GET /passkey/generate-register-options', undefined],
      ['POST /passkey/verify-registration', { response: {} }],
      ['GET /passkey/list-user-passkeys', undefined],
      ['POST /passkey/delete-passkey', { id: '01900000-0000-7000-8000-000000000001' }],
    ] as const) {
      await expectFenced(staffAuthRequest(route, body, cookie));
    }
    expect((await staffApp().call('staff.me', undefined, cookie)).status).toBe(200);
  });

  it('a sign-in that used up its code stays a 500', async () => {
    const user = await createStaffUser('owner');
    const app = staffApp(quiet);
    await app.fetch(
      staffAuthRequest('POST /email-otp/send-verification-otp', {
        email: user.email,
        type: 'sign-in',
      }),
    );
    const relay = await fence((text) => text.includes('insert into "staff"."session"'));
    const otp = staffCode(user.email);
    const res = await app.fetch(
      staffAuthRequest('POST /sign-in/email-otp', { email: user.email, otp }),
    );
    expect(relay.ended()).toBeGreaterThan(0);
    expect(res.status).toBe(500);
    expect(res.headers.get('retry-after')).toBeNull();
  });
});
