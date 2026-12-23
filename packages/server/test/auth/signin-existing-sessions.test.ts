// Sessions from before the release (docs/design/part-05.md 3.5; docs/contracts/tenancy.md §6.4;
// step T05S04). Their six columns of design 3.1 are null: they keep working with the same cookie,
// read as an emailed-code sign-in with "Stay signed in" (idle 30 days), and their total limit is
// set at their first use to the later of `created_at + 90 days` and "30 days from now".
import { createTestTenant } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { authRouter, createAuth, getSession } from '../../src/auth/index.ts';
import { codeBox, cookieOf, get, post, sql, unique } from './support.ts';

const DAY_MS = 86_400_000;

interface Row {
  methods: string[] | null;
  authenticated_at: Date | null;
  remember: boolean | null;
  idle_seconds: number | null;
  absolute_expires_at: Date | null;
  pending: string | null;
  expires_at: Date;
  created_at: Date;
}

const near = (a: Date | null | undefined, b: number, ms = 60_000) =>
  Math.abs((a?.getTime() ?? 0) - b) < ms;

describe('a session from before the release', () => {
  const box = codeBox();
  const auth = createAuth({ sendCode: box.sendCode });
  const router = authRouter(auth);

  /**
   * A session as the release finds it: signed in `ageDays` ago, `leftDays` of its 30 days left,
   * the six columns null. The cookie is the one the browser kept.
   */
  async function oldSession(ageDays: number, leftDays: number) {
    const tenant = await createTestTenant();
    const email = `${unique('old')}@example.test`;
    await router.fetch(
      post(tenant.host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
    );
    const res = await router.fetch(
      post(tenant.host, '/sign-in/email-otp', { email, otp: box.codes.get(email) }),
    );
    expect(res.status).toBe(200);
    const cookie = cookieOf(res);
    const { user } = (await res.json()) as { user: { id: string } };
    await sql(
      `update auth.session set methods = null, authenticated_at = null, remember = null,
              idle_seconds = null, absolute_expires_at = null, pending = null,
              created_at = now() - make_interval(secs => $2::float8 * 86400),
              updated_at = now() - make_interval(secs => $2::float8 * 86400),
              expires_at = now() + make_interval(secs => $3::float8 * 86400)
        where user_id = $1::uuid`,
      [user.id, ageDays, leftDays],
    );
    const row = async (): Promise<Row> =>
      (
        (await sql(
          `select methods, authenticated_at, remember, idle_seconds, absolute_expires_at, pending,
                  expires_at, created_at
             from auth.session where user_id = $1::uuid`,
          [user.id],
        )) as unknown as Row[]
      )[0] as Row;
    const read = () =>
      getSession(new Request(`https://${tenant.host}/`, { headers: { cookie } }), auth);
    return { tenant, cookie, row, read, userId: user.id, before: await row() };
  }

  it('keeps working with the same cookie, read by the null rules', async () => {
    const { tenant, cookie, read, before } = await oldSession(10, 20);
    const session = await read();
    expect(session).not.toBeNull();
    expect(session?.methods).toEqual(['email-code']);
    expect(session?.authenticatedAt.getTime()).toBe(before.created_at.getTime());
    expect(session?.remember).toBe(true);
    expect(session?.pending).toBeNull();
    // The library's own route answers the same cookie too.
    const answer = await router.fetch(get(tenant.host, '/get-session', cookie));
    expect(answer.status).toBe(200);
    expect(((await answer.json()) as { session?: { id?: string } } | null)?.session?.id).toBe(
      session?.sessionId,
    );
  });

  it('its total limit is set at first use to created_at + 90 days when that is later', async () => {
    const { read, row, before } = await oldSession(10, 20);
    await read();
    const after = await row();
    // created 10 days ago: created_at + 90 days (80 days from now) beats 30 days from now.
    expect(after.absolute_expires_at?.getTime()).toBe(before.created_at.getTime() + 90 * DAY_MS);
    // 20 of its 30 idle days left (under 90 %): extended to 30 days from now, within the limit.
    expect(near(after.expires_at, Date.now() + 30 * DAY_MS)).toBe(true);
    // The other columns stay null: the null rules keep reading them.
    expect([after.methods, after.authenticated_at, after.remember, after.idle_seconds]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it('its total limit is set at first use to 30 days from now when that is later', async () => {
    const { read, row } = await oldSession(80, 29.9);
    const session = await read();
    expect(session).not.toBeNull();
    const after = await row();
    // created 80 days ago: created_at + 90 days is 10 days from now; 30 days from now wins.
    expect(near(after.absolute_expires_at, Date.now() + 30 * DAY_MS)).toBe(true);
    // More than 90 % of its idle limit was left: the expiry itself did not move.
    expect(near(after.expires_at, Date.now() + 29.9 * DAY_MS)).toBe(true);
  });

  it('is set once: later uses keep the limit, and nobody keeps a session past it', async () => {
    const { read, row, userId } = await oldSession(80, 29.9);
    await read();
    const first = await row();
    await read();
    expect((await row()).absolute_expires_at?.getTime()).toBe(first.absolute_expires_at?.getTime());
    // Unused until its total limit: refused.
    await sql(
      `update auth.session set absolute_expires_at = now() - interval '1 second',
              expires_at = now() - interval '1 second'
        where user_id = $1::uuid`,
      [userId],
    );
    expect(await read()).toBeNull();
  });

  it('an expired one stays expired', async () => {
    const { read } = await oldSession(40, -1);
    expect(await read()).toBeNull();
  });
});
