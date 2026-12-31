// The time a staff user has for enrolling an authenticator (keeper repairs 16; docs/design/part-12.md
// 2.4, packages/server-admin/src/auth/enrolment.ts): while it runs the emailed code opens the
// enrolment, afterwards it opens nothing; a manager gives the days anew, on record; the alert names
// who has none after a day; and the last manager who can still sign in is not removed. The way back
// when nobody can sign in is `pnpm staff:owner` (tools/staff/test/owner.test.ts).
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  enrolmentOpen,
  lastManagerLeft,
  STAFF_ENROL_DAYS,
  secondFactorKey,
  staffInstanceOf,
  staffWithoutAuthenticator,
  totpCode,
  totpSecretOf,
} from '../../src/auth/index.ts';
import { FLEET_RULES } from '../../src/fleet/alert-rules.ts';
import { STAFF_NOT_ENROLLED_RULE, staffNotEnrolledRule } from '../../src/fleet/staff-enrolment.ts';
import {
  createStaffUser,
  type StaffTestSession,
  signInStaff,
  signInWithEmailCode,
  staffApp,
  staffAuthRequest,
  staffTestAuth,
  verifyAuthenticatorCode,
} from '../../src/testing.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const DAY_MS = 86_400_000;
const app = staffApp();

const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** Moves the end of the person's time to `offset` (an interval) from now; null: no value. */
const endsIn = (staffId: string, offset: string | null) =>
  sql('update staff."user" set enrol_until = now() + $2::interval where id = $1::uuid', [
    staffId,
    offset,
  ]);

const made: string[] = [];
/** A staff user of this file without an authenticator (disabled at the end, below). */
async function newcomer(roleKey: string) {
  const user = await createStaffUser(roleKey, { enrolled: false });
  made.push(user.staffId);
  return user;
}
// Nobody is left for the alert rule of another file's tick to see.
afterAll(() => sql('update staff."user" set banned = true where id = any($1::uuid[])', [made]));

const rowOf = async (staffId: string) => {
  const [row] = await sql<{ marked: boolean | null; until: Date | null; sessions: number }>(
    `select u.two_factor_enabled as marked, u.enrol_until as until,
            (select count(*)::int from staff.session s where s.user_id = u.id) as sessions
       from staff."user" u where u.id = $1::uuid`,
    [staffId],
  );
  return row as NonNullable<typeof row>;
};

const post = (route: string, body: unknown, cookie: string) =>
  app.fetch(staffAuthRequest(`POST ${route}`, body, cookie));

/** Starts an enrolment in the session; the secret. */
async function enable(cookie: string): Promise<string> {
  const res = await post('/two-factor/enable', { method: 'totp' }, cookie);
  expect(res.status).toBe(200);
  return totpSecretOf(((await res.json()) as { totpURI: string }).totpURI);
}

const closed = async (res: Response) => {
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ code: 'ENROLMENT_CLOSED' });
};

describe('the time to enrol', () => {
  it('is three days: for a user the server adds, and by the default of the column', async () => {
    expect(STAFF_ENROL_DAYS).toBe(3);
    const added = await newcomer('support');
    const plain = newId();
    await sql(
      `insert into staff."user" (id, name, email, role_key) values ($1::uuid, 'Plain', $2, 'support')`,
      [plain, `plain.${plain.slice(-12)}@staff.test`],
    );
    for (const id of [added.staffId, plain]) {
      const left = ((await rowOf(id)).until?.getTime() ?? 0) - Date.now();
      expect(Math.abs(left - 3 * DAY_MS)).toBeLessThan(60_000);
    }
  });

  it('no value, one that is no time, and the end itself are closed', () => {
    const now = Date.parse('2027-01-04T00:00:00Z');
    expect(enrolmentOpen(null, now)).toBe(false);
    expect(enrolmentOpen({}, now)).toBe(false);
    expect(enrolmentOpen({ enrolUntil: null }, now)).toBe(false);
    expect(enrolmentOpen({ enrolUntil: 'soon' }, now)).toBe(false);
    expect(enrolmentOpen({ enrolUntil: new Date(now) }, now)).toBe(false);
    expect(enrolmentOpen({ enrolUntil: new Date(now + 1) }, now)).toBe(true);
  });

  it.each([['-1 second'], [null]])('over (%s): the emailed code gives no session', async (end) => {
    const user = await newcomer('owner');
    await endsIn(user.staffId, end);
    const first = await signInWithEmailCode(user.email);
    await closed(first.res);
    expect(first.cookie).not.toMatch(/session_token=/);
    expect((await rowOf(user.staffId)).sessions).toBe(0);
  });

  it('over: a wrong code is refused as ever, so only the mailbox learns of it', async () => {
    const user = await newcomer('owner');
    await endsIn(user.staffId, '-1 second');
    const res = await post('/sign-in/email-otp', { email: user.email, otp: 'wrong0' }, '');
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'INVALID_OTP' });
  });

  it('over: a session from before neither starts nor finishes an enrolment', async () => {
    const user = await newcomer('owner');
    const { cookie } = await signInWithEmailCode(user.email);
    const secret = await enable(cookie);
    await endsIn(user.staffId, '-1 second');
    await closed(await post('/two-factor/enable', { method: 'totp' }, cookie));
    await closed((await verifyAuthenticatorCode(totpCode(secret), cookie)).res);
    expect((await rowOf(user.staffId)).marked).toBe(false);
    expect((await app.call('staff.me', undefined, cookie)).status).toBe(401);
  });

  it('over: a session that proved more than the mailbox may still enrol', async () => {
    const user = await newcomer('owner');
    const { cookie } = await signInWithEmailCode(user.email);
    const [session] = await sql<{ id: string }>(
      'select id::text as id from staff.session where user_id = $1::uuid',
      [user.staffId],
    );
    // The mark a passkey sign-in leaves.
    await sql(
      `insert into staff.verification (id, identifier, value, expires_at)
       values ($1::uuid, $2, $3, now() + interval '1 hour')`,
      [newId(), secondFactorKey(session?.id as string), user.staffId],
    );
    await endsIn(user.staffId, '-1 second');
    const secret = await enable(cookie);
    expect((await verifyAuthenticatorCode(totpCode(secret), cookie)).res.status).toBe(200);
  });

  it.each([
    ['of somebody else', newId(), '1 hour'],
    ['that has run out', null, '-1 second'],
  ])('over: a mark %s proves nothing', async (_name, other, ends) => {
    const user = await newcomer('owner');
    const { cookie } = await signInWithEmailCode(user.email);
    await sql(
      `insert into staff.verification (id, identifier, value, expires_at)
       select $1::uuid, 'staff-second-factor-' || s.id, $2, now() + $3::interval
         from staff.session s where s.user_id = $4::uuid`,
      [newId(), other ?? user.staffId, ends, user.staffId],
    );
    await endsIn(user.staffId, '-1 second');
    await closed(await post('/two-factor/enable', { method: 'totp' }, cookie));
  });

  it('over: nothing changes for somebody with an authenticator', async () => {
    const user = await createStaffUser('owner');
    await endsIn(user.staffId, '-30 days');
    const first = await signInWithEmailCode(user.email);
    expect(first.body).toMatchObject({ twoFactorRedirect: true });
    const second = await verifyAuthenticatorCode(totpCode(user.totpSecret as string), first.cookie);
    expect((await app.call('staff.me', undefined, second.cookie)).status).toBe(200);
  });

  it('no answer of the sign-in shows it', async () => {
    const user = await newcomer('owner');
    const first = await signInWithEmailCode(user.email);
    expect(JSON.stringify(first.body)).not.toMatch(/enrol/i);
    const session = await app.fetch(staffAuthRequest('GET /get-session', undefined, first.cookie));
    const text = await session.text();
    expect(text).toContain(user.email);
    expect(text).not.toMatch(/enrol/i);
  });

  it('a first confirmation that fails leaves nobody marked, and the person enrols after it', async () => {
    const user = await newcomer('owner');
    const { cookie } = await signInWithEmailCode(user.email);
    const secret = await enable(cookie);
    const { internalAdapter } = await staffInstanceOf(staffTestAuth()).$context;
    vi.spyOn(internalAdapter, 'createSession').mockRejectedValueOnce(new Error('no room'));
    const status = await verifyAuthenticatorCode(totpCode(secret), cookie).then(
      ({ res }) => res.status,
      () => 500,
    );
    expect(status).toBe(500);
    expect((await rowOf(user.staffId)).marked).toBe(false);
    const again = await signInWithEmailCode(user.email);
    expect((await verifyAuthenticatorCode(totpCode(secret), again.cookie)).res.status).toBe(200);
  });
});

describe('staffUsers.openEnrolment', () => {
  let owner: StaffTestSession;
  beforeAll(async () => {
    owner = await signInStaff('owner');
  });
  const open = (staffId: string, cookie = owner.cookie) =>
    app.call('staffUsers.openEnrolment', { staffId }, cookie);
  const issue = (data: unknown) =>
    (data as { data?: { issues?: { code: string }[] } }).data?.issues?.[0]?.code;
  const audits = (staffId: string) =>
    sql<{ staff_id: string; detail: Record<string, unknown> }>(
      `select staff_id::text as staff_id, detail from platform.staff_audit
        where target = $1 and action = 'staffUsers.openEnrolment'`,
      [`staff:${staffId}`],
    );

  it('gives the days anew, on record, and the person enrols', async () => {
    const user = await newcomer('support');
    await endsIn(user.staffId, '-10 days');
    await closed((await signInWithEmailCode(user.email)).res);
    expect(await open(user.staffId)).toEqual({ status: 200, data: { staffId: user.staffId } });
    const { until } = await rowOf(user.staffId);
    expect(Math.abs((until?.getTime() ?? 0) - Date.now() - 3 * DAY_MS)).toBeLessThan(60_000);
    expect(await audits(user.staffId)).toEqual([
      {
        staff_id: owner.staffId,
        detail: {
          enrolUntil: until?.toISOString(),
          input: { staffId: user.staffId },
          requestId: expect.any(String),
        },
      },
    ]);
    const { cookie } = await signInWithEmailCode(user.email);
    const done = await verifyAuthenticatorCode(totpCode(await enable(cookie)), cookie);
    expect((await app.call('staff.me', undefined, done.cookie)).status).toBe(200);
  });

  it('clears a mark that no confirmed authenticator stands behind', async () => {
    const user = await newcomer('support');
    const { cookie } = await signInWithEmailCode(user.email);
    await enable(cookie);
    await sql('update staff."user" set two_factor_enabled = true where id = $1::uuid', [
      user.staffId,
    ]);
    expect((await open(user.staffId)).status).toBe(200);
    expect((await rowOf(user.staffId)).marked).toBe(false);
  });

  it('is refused for somebody who has one, oneself, a stronger person and nobody', async () => {
    const enrolled = await createStaffUser('support');
    const before = await rowOf(enrolled.staffId);
    expect(issue((await open(enrolled.staffId)).data)).toBe('already_enrolled');
    expect(await rowOf(enrolled.staffId)).toEqual(before);
    expect(issue((await open(owner.staffId)).data)).toBe('own_account');
    expect((await open(newId())).status).toBe(404);
    expect((await open('x')).status).toBe(422);
    const support = await signInStaff('support');
    const waiting = await newcomer('owner');
    expect((await open(waiting.staffId, support.cookie)).status).toBe(403);
    expect((await open(waiting.staffId, '')).status).toBe(401);
    const key = `enrol-${newId().slice(-10)}`;
    await sql('insert into staff.roles (key, name, permissions) values ($1, $1, $2::text[])', [
      key,
      ['staff.manage'],
    ]);
    const lesser = await signInStaff(key);
    expect(issue((await open(waiting.staffId, lesser.cookie)).data)).toBe('exceeds_own_rights');
    for (const id of [enrolled.staffId, owner.staffId, waiting.staffId]) {
      expect(await audits(id)).toEqual([]);
    }
  });
});

describe('the alert staff_not_enrolled', () => {
  it('is an hourly warning, one for each person, naming the staff id', async () => {
    expect(FLEET_RULES).toContain(STAFF_NOT_ENROLLED_RULE);
    expect(STAFF_NOT_ENROLLED_RULE).toMatchObject({
      code: 'staff_not_enrolled',
      severity: 'warning',
      subjectKind: 'platform',
      everySeconds: 3600,
    });
    const [a, b] = [newId(), newId()];
    const now = new Date();
    expect(await staffNotEnrolledRule(async () => []).evaluate({ now })).toEqual([]);
    expect(await staffNotEnrolledRule(async () => [a, b]).evaluate({ now })).toEqual([
      { key: `staff_not_enrolled:${a}`, subjectId: null, params: { staffId: a } },
      { key: `staff_not_enrolled:${b}`, subjectId: null, params: { staffId: b } },
    ]);
  });

  it('counts whoever may sign in and has had none for a day', async () => {
    // Planted and read as the role the rule reads with, in one transaction that is rolled back.
    await withConn('admin', 'platform', async (c) => {
      await c.query('begin');
      try {
        await planted(c);
      } finally {
        await c.query('rollback');
      }
    });
  });

  type Conn = Parameters<Parameters<typeof withConn>[2]>[0];
  async function planted(c: Conn): Promise<void> {
    const person = async (end: string | null, verified: boolean | null = null, banned = false) => {
      const id = newId();
      await c.query(
        `insert into staff."user" (id, name, email, role_key, banned, enrol_until)
         values ($1::uuid, 'P', $2, 'support', $3, now() + $4::interval)`,
        [id, `${id}@staff.test`, banned, end],
      );
      if (verified !== null) {
        await c.query(
          `insert into staff.two_factor (id, secret, backup_codes, user_id, verified)
           values ($1::uuid, 'x', 'x', $2::uuid, $3)`,
          [newId(), id, verified],
        );
      }
      return id;
    };
    const day = await person('47 hours 59 minutes');
    const over = await person('-5 days');
    const none = await person(null);
    const young = await person('48 hours 1 minute');
    const has = await person('-5 days', true);
    const disabled = await person('-5 days', null, true);
    // An enrolment that was started and never confirmed is none.
    const started = await person('-5 days', false);
    const found = await staffWithoutAuthenticator(c);
    const mine = [day, over, none, young, has, disabled, started].filter((id) =>
      found.includes(id),
    );
    expect(mine).toEqual([day, over, none, started]);
  }
});

describe('the last manager who can sign in', () => {
  let db: ScratchPlatform;
  beforeAll(() => {
    db = createScratchPlatform('enrol');
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => db?.drop(), SCRATCH_TIMEOUT_MS);

  it('is not removed for one whose time to enrol is over; an authenticator or a passkey counts', async () => {
    const [last, other] = [newId(), newId()];
    await db.admin.query(
      `insert into staff."user" (id, name, email, role_key, two_factor_enabled)
       values ($1::uuid, 'A', 'a@staff.test', 'owner', true),
              ($2::uuid, 'B', 'b@staff.test', 'owner', false)`,
      [last, other],
    );
    const without = () =>
      db.admin.transaction((tx) => lastManagerLeft(tx, { kind: 'disable', staffId: last }));
    expect(await without()).toBe(false);
    await db.admin.query(
      `update staff."user" set enrol_until = now() - interval '1 second' where id = $1::uuid`,
      [other],
    );
    expect(await without()).toBe(true);
    await db.admin.query(
      `insert into staff.passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up)
       values ($1::uuid, 'k', $2::uuid, 'c', 0, 'singleDevice', false)`,
      [newId(), other],
    );
    expect(await without()).toBe(false);
    await db.admin.query('delete from staff.passkey');
    await db.admin.query('update staff."user" set two_factor_enabled = true where id = $1::uuid', [
      other,
    ]);
    // A mark alone signs nobody in.
    expect(await without()).toBe(true);
    await db.admin.query(
      `insert into staff.two_factor (id, secret, backup_codes, user_id, verified)
       values ($1::uuid, 'x', 'x', $2::uuid, true)`,
      [newId(), other],
    );
    expect(await without()).toBe(false);
  });
});
