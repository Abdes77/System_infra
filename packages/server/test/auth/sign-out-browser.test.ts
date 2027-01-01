// Signing out ends the whole sign-in of that browser (keeper repairs 16, SR-6; platform migration
// 1291): the session at the platform address and every workspace opened from it, from whichever of
// them the person signs out, and nothing that leads back in. Other browsers of the person, support
// sessions and a sign-in made at a workspace itself are their own.
import { createHash } from 'node:crypto';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  authRouter,
  browserLink,
  createAuth,
  createHandoffSession,
  handoffFrom,
} from '../../src/auth/index.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
import { Jar, secondFactorSetup, sessionRows, userIdOf } from './second-factor-support.ts';
import { codeBox, cookieOf, post, sql, unique } from './support.ts';

const box = codeBox();
const auth = createAuth({ sendCode: box.sendCode, seatLimit: async () => 100 });
const router = authRouter(auth);
const app = testApp({ auth });

interface Signed {
  cookie: string;
  userId: string;
  host: string;
}
const email = `${unique('browser')}@example.test`;
const person = `${unique('later')}@example.test`;
let first: SeededTenant;
let second: SeededTenant;
let appHost = '';

beforeAll(async () => {
  first = await seedTenant({ subdomain: unique('ba'), plan: 'standard', users: [email, person] });
  second = await seedTenant({ subdomain: unique('bb'), plan: 'standard', users: [email, person] });
  appHost = `app.${first.host.slice(first.subdomain.length + 1)}`;
});
afterAll(async () => {
  await sql(
    'delete from auth.session where user_id = (select id from auth."user" where email = $1)',
    [email],
  );
});

async function signIn(host: string, address = email): Promise<Signed> {
  await router.fetch(
    post(host, '/email-otp/send-verification-otp', { email: address, type: 'sign-in' }),
  );
  const res = await router.fetch(
    post(host, '/sign-in/email-otp', { email: address, otp: box.codes.get(address) }),
  );
  expect(res.status).toBe(200);
  const { user } = (await res.json()) as { user: { id: string } };
  return { cookie: cookieOf(res), userId: user.id, host };
}

/** The address `tenants.handoff` leads to from the platform session. */
async function ticket(from: Signed, to: SeededTenant): Promise<URL> {
  const res = await app.as(from, appHost).call('tenants.handoff', { tenantId: to.tenantId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return new URL((res.data as { url: string }).url);
}
const redeem = (url: URL) => app.as(null, url.host).get(url.pathname + url.search);

/** A workspace opened from the platform session. */
async function open(from: Signed, to: SeededTenant): Promise<Signed> {
  const res = await redeem(await ticket(from, to));
  expect(res.status).toBe(302);
  return { cookie: cookieOf(res), userId: from.userId, host: to.host };
}
const signOut = async (who: Signed) =>
  (await router.fetch(post(who.host, '/sign-out', {}, who.cookie))).status;
/** Whether the session still opens something. */
const alive = async (who: Signed) =>
  (
    await app
      .as(who, who.host)
      .call(who.host === appHost ? 'tenants.mine' : 'me.get', who.host === appHost ? {} : undefined)
  ).status === 200;

describe('signing out', () => {
  it.each([
    ['a workspace', 1],
    ['the other workspace', 2],
    ['the platform address', 0],
  ])('at %s ends the platform session and every workspace opened from it', async (_, at) => {
    const platform = await signIn(appHost);
    const all = [platform, await open(platform, first), await open(platform, second)];
    // The same person in another browser, the same two places.
    const elsewhere = await signIn(appHost);
    const others = [elsewhere, await open(elsewhere, first)];
    expect(await Promise.all([...all, ...others].map(alive))).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);

    expect(await signOut(all[at] as Signed)).toBe(200);
    expect(await Promise.all(all.map(alive))).toEqual([false, false, false]);
    // The next person at this browser is led nowhere.
    const res = await app
      .as(platform, appHost)
      .call('tenants.handoff', { tenantId: first.tenantId });
    expect(res.status).toBe(401);
    expect(await Promise.all(others.map(alive))).toEqual([true, true]);
    await signOut(elsewhere);
  });

  it('a ticket that was made before it opens nothing after it', async () => {
    const platform = await signIn(appHost);
    const url = await ticket(platform, first);
    expect(await signOut(platform)).toBe(200);
    const res = await redeem(url);
    expect(res.status).toBe(403);
    expect(res.headers.getSetCookie().join()).not.toMatch(/session_token=[^;]/);
  });

  it('a sign-in at a workspace itself is a sign-in of its own', async () => {
    const platform = await signIn(appHost);
    const direct = await signIn(first.host);
    expect(await signOut(direct)).toBe(200);
    expect([await alive(direct), await alive(platform)]).toEqual([false, true]);
    await signOut(platform);
  });

  it('a session that replaces another, as when an authenticator is added, keeps its sign-in', async () => {
    const other = secondFactorSetup();
    try {
      const address = `${unique('replaced')}@example.test`;
      const jar = new Jar();
      expect((await other.signInByCode(jar, address)).status).toBe(200);
      const userId = await userIdOf(address);
      const of = () =>
        sql('select token, browser_id from auth.session where user_id = $1::uuid', [userId]);
      const [before] = await of();
      const proof = { methods: ['email-code'], authenticatedAt: new Date(), remember: false };
      const made = await platformApi().signin_handoff_create(userId, first.tenantId, proof);
      expect(await platformApi().signin_handoff_from(made.id, String(before?.token))).toBe(true);
      await other.enrol(jar);
      const after = await of();
      expect(after).toHaveLength(1);
      expect(after[0]?.token).not.toBe(before?.token);
      expect(after[0]?.browser_id).toBe(before?.browser_id);
      expect((await other.send(jar, '/sign-out', {})).status).toBe(200);
      expect(await sessionRows(userId)).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('a session from before the migration ends alone, and so does nothing of anybody else', async () => {
    const platform = await signIn(appHost);
    const old = await open(platform, first);
    await sql(
      `update auth.session set browser_id = null where user_id = $1::uuid and tenant_id = $2::uuid`,
      [platform.userId, first.tenantId],
    );
    expect(await signOut(old)).toBe(200);
    expect([await alive(old), await alive(platform)]).toEqual([false, true]);
    await signOut(platform);
  });

  it('leaves a support session of the person alone, and a support session ends only itself', async () => {
    const platform = await signIn(appHost);
    const mine = await open(platform, first);
    const [staff] = await sql(
      `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id,
                                 support_staff_id, host)
       values (gen_random_uuid(), now() + interval '1 hour', $1, now(), $2::uuid, $3::uuid,
               gen_random_uuid(), $4)
       returning token`,
      [unique('support'), platform.userId, first.tenantId, first.host],
    );
    const token = String(staff?.token);
    const left = async () =>
      (await sql('select 1 from auth.session where token = $1', [token])).length;
    expect(await signOut(mine)).toBe(200);
    expect(await left()).toBe(1);
    const again = await signIn(appHost);
    expect(await platformApi().signin_sign_out(token)).toBe(1);
    expect([await left(), await alive(again)]).toEqual([0, true]);
    await signOut(again);
  });
});

/** A browser: its cookies, kept for each address. */
class Browser {
  private readonly jars = new Map<string, Jar>();
  constructor(private readonly address: string) {}
  jar(host: string): Jar {
    const jar = this.jars.get(host) ?? new Jar();
    this.jars.set(host, jar);
    return jar;
  }
  async signIn(host: string, address = this.address): Promise<void> {
    const jar = this.jar(host);
    await router.fetch(
      post(host, '/email-otp/send-verification-otp', { email: address, type: 'sign-in' }),
    );
    const body = { email: address, otp: box.codes.get(address) };
    const res = jar.take(await router.fetch(post(host, '/sign-in/email-otp', body, jar.header())));
    expect(res.status).toBe(200);
  }
  who(host: string, userId: string): Signed {
    return { host, userId, cookie: this.jar(host).header() };
  }
  async open(to: SeededTenant, userId: string): Promise<void> {
    const res = await redeem(await ticket(this.who(appHost, userId), to));
    expect(res.status).toBe(302);
    this.jar(to.host).take(res);
  }
}

describe('a later sign-in in the same browser', () => {
  let userId = '';
  beforeAll(async () => {
    await new Browser(person).signIn(appHost);
    userId = await userIdOf(person);
  });
  const ended = () => sql('delete from auth.session where user_id = $1::uuid', [userId]);
  const hosts = (b: Browser, ...at: string[]) =>
    Promise.all(at.map((h) => alive(b.who(h, userId))));

  it.each(['ran out', 'is still there'])(
    'at the platform address, where the one before %s, joins it',
    async (how) => {
      await ended();
      const b = new Browser(person);
      await b.signIn(appHost);
      await b.open(first, userId);
      if (how === 'ran out') {
        await sql('delete from auth.session where user_id = $1::uuid and tenant_id is null', [
          userId,
        ]);
      }
      await b.signIn(appHost);
      await b.open(second, userId);
      expect(await hosts(b, appHost, first.host, second.host)).toEqual([true, true, true]);
      expect(await signOut(b.who(first.host, userId))).toBe(200);
      expect(await hosts(b, appHost, first.host, second.host)).toEqual([false, false, false]);
      expect(await sessionRows(userId)).toEqual([]);
    },
  );

  it('at a workspace, sent there by the picker, joins the one of the platform address', async () => {
    await ended();
    const b = new Browser(person);
    await b.signIn(appHost);
    const [row] = await sql('select browser_id from auth.session where user_id = $1::uuid', [
      userId,
    ]);
    const led = await app
      .as(null, first.host)
      .get(`/api/handoff/signin?from=${browserLink(String(row?.browser_id))}`);
    expect([led.status, led.headers.get('location')]).toEqual([302, '/login']);
    b.jar(first.host).take(led);
    await b.signIn(first.host);
    expect(await signOut(b.who(first.host, userId))).toBe(200);
    expect(await hosts(b, appHost, first.host)).toEqual([false, false]);
  });

  it('with the name of a sign-in of somebody else, or an ended one, joins nothing', async () => {
    await ended();
    const other = await signIn(appHost);
    const [theirs] = await sql(
      'select browser_id from auth.session where user_id = $1::uuid limit 1',
      [other.userId],
    );
    for (const name of [theirs?.browser_id, crypto.randomUUID(), "x'; --", '']) {
      const b = new Browser(person);
      b.jar(appHost).cookies.set('__Host-erp.browser', String(name));
      await b.signIn(appHost);
      expect(b.jar(appHost).cookies.get('__Host-erp.browser')).not.toBe(String(name));
      expect(await signOut(b.who(appHost, userId))).toBe(200);
      expect(await alive(other)).toBe(true);
    }
    await signOut(other);
  });

  it('of another person names their own, and each signs out alone', async () => {
    await ended();
    const b = new Browser(person);
    await b.signIn(appHost);
    await b.open(first, userId);
    await b.signIn(appHost, email);
    const theirs = b.who(appHost, await userIdOf(email));
    expect(await signOut(theirs)).toBe(200);
    expect(await hosts(b, first.host)).toEqual([true]);
    // And the first, back again, joins what they still have there.
    await sql('delete from auth.session where user_id = $1::uuid and tenant_id is null', [userId]);
    await b.signIn(appHost);
    expect(await signOut(b.who(first.host, userId))).toBe(200);
    expect(await hosts(b, appHost, first.host)).toEqual([false, false]);
  });

  it('takes the others of its own sign-in along', async () => {
    await ended();
    const b = new Browser(person);
    await b.signIn(appHost);
    await b.open(first, userId);
    const c = new Browser(person);
    await c.signIn(appHost);
    const rows = await sql(
      'select token, browser_id, tenant_id from auth.session where user_id = $1::uuid',
      [userId],
    );
    const workspace = rows.find((r) => r.tenant_id !== null);
    const platform = rows.find(
      (r) => r.tenant_id === null && r.browser_id === workspace?.browser_id,
    );
    const other = rows.find((r) => r.browser_id !== workspace?.browser_id);
    const now = await platformApi().signin_browser_join(
      String(platform?.token),
      String(other?.browser_id),
    );
    expect(now).toBe(other?.browser_id);
    expect(await platformApi().signin_sign_out(String(other?.token))).toBe(3);
  });

  it('the cookie belongs to one address, is read by no script and keeps the last four names', async () => {
    await ended();
    const names = Array.from({ length: 5 }, () => crypto.randomUUID());
    const b = new Browser(person);
    b.jar(appHost).cookies.set('__Host-erp.browser', names.join('.'));
    await b.signIn(appHost);
    const kept = b.jar(appHost).cookies.get('__Host-erp.browser')?.split('.') ?? [];
    expect(kept).toHaveLength(4);
    expect(kept.slice(1)).toEqual(names.slice(0, 3));
    // The sign-in's own answer sets it with the same attributes as the hand-off's below.
    const again = await router.fetch(
      post(appHost, '/email-otp/send-verification-otp', { email: person, type: 'sign-in' }),
    );
    expect(again.status).toBe(200);
    const made = await router.fetch(
      post(appHost, '/sign-in/email-otp', { email: person, otp: box.codes.get(person) }),
    );
    const [own = ''] = made.headers
      .getSetCookie()
      .filter((c) => c.startsWith('__Host-erp.browser='));
    const attributes = ['HttpOnly', 'Max-Age=34560000', 'Path=/', 'SameSite=None', 'Secure'];
    expect(own.split('; ').slice(1).sort()).toEqual(attributes);
    const res = await redeem(await ticket(b.who(appHost, userId), first));
    const [line = ''] = res.headers
      .getSetCookie()
      .filter((c) => c.startsWith('__Host-erp.browser='));
    expect(line.split('; ').slice(1).sort()).toEqual(attributes);
    expect(line.slice('__Host-erp.browser='.length).split(/[.;]/)[0]).toBe(kept[0]);
  });

  it('the way to the sign-in page names a sign-in only with a link that is ours and new', async () => {
    const id = crypto.randomUUID();
    const led = (host: string, from: string) =>
      app.as(null, host).get(`/api/handoff/signin?from=${encodeURIComponent(from)}`);
    expect((await led(appHost, browserLink(id))).status).toBe(404);
    for (const from of ['', id, `${browserLink(id)}x`, browserLink(id, Date.now() - 121_000)]) {
      const res = await led(first.host, from);
      expect([res.status, res.headers.get('location')]).toEqual([302, '/login']);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
    expect((await led(first.host, browserLink(id))).headers.getSetCookie()).toHaveLength(1);
  });

  it.each([
    ['/p/1?a=b c', '/login?next=%2Fp%2F1%3Fa%3Db%20c'],
    ['//evil.example', '/login'],
    ['https://evil.example/', '/login'],
    ['/\\evil.example', '/login'],
    ['/', '/login'],
  ])(
    'the way to the sign-in page keeps the page wanted there, %s, only as a path',
    async (next, to) => {
      const query = new URLSearchParams({ from: browserLink(crypto.randomUUID()), next });
      const res = await app.as(null, first.host).get(`/api/handoff/signin?${query}`);
      expect([res.status, res.headers.get('location')]).toEqual([302, to]);
    },
  );
});

describe('a sign-out and the sessions made around it', () => {
  type Query = (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>;
  /** Runs `work` in a transaction that stays open until `close` is called. */
  function held(work: (q: Query) => Promise<unknown>) {
    let close = () => {};
    const gate = new Promise<void>((resolve) => (close = resolve));
    let worked = () => {};
    const done = new Promise<void>((resolve) => (worked = resolve));
    const over = withConn('client', 'platform', async (c) => {
      const q: Query = async (text, values) => (await c.query(text, values)) as never;
      await q('begin');
      try {
        await work(q);
        worked();
        await gate;
        await q('commit');
      } catch (error) {
        await q('rollback');
        throw error;
      }
    });
    over.catch(() => {});
    return { close, done, over };
  }
  const still = <T>(p: Promise<T>) =>
    Promise.race([
      p.then(
        () => 'over',
        () => 'over',
      ),
      new Promise((r) => setTimeout(r, 300, 'waits')),
    ]);
  const insert = (q: Query, row: object) =>
    q('select platform_api.auth_session_insert($1::text::jsonb)', [JSON.stringify(row)]);

  /** A platform session, and the rows of `n` hand-offs redeemed from it. */
  async function around(n: number) {
    const platform = await signIn(appHost);
    await sql('delete from auth.session where user_id = $1::uuid and token <> $2', [
      platform.userId,
      decodeURIComponent(platform.cookie.split('=')[1] ?? '').split('.')[0],
    ]);
    const [{ token } = { token: '' }] = await sql(
      'select token from auth.session where user_id = $1::uuid',
      [platform.userId],
    );
    const rows = [];
    for (let i = 0; i < n; i += 1) {
      const url = await ticket(platform, first);
      const secret = url.searchParams.get('token') as string;
      const made = await platformApi().handoff_redeem(
        createHash('sha256').update(secret).digest('hex'),
      );
      rows.push({
        id: crypto.randomUUID(),
        token: unique('around'),
        user_id: platform.userId,
        tenant_id: first.tenantId,
        handoff_id: made?.id,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        updated_at: new Date().toISOString(),
      });
    }
    return { token: String(token), rows, left: () => sessionRows(platform.userId) };
  }

  it('waits for a session being made, and ends it', async () => {
    const { token, rows, left } = await around(1);
    const making = held((q) => insert(q, rows[0] as object));
    await making.done;
    const out = platformApi().signin_sign_out(token);
    expect(await still(out)).toBe('waits');
    making.close();
    await making.over;
    expect(await out).toBe(2);
    expect(await left()).toEqual([]);
  });

  it('refuses the session of a hand-off that waited for it', async () => {
    const { token, rows, left } = await around(1);
    const leaving = held((q) => q('select platform_api.signin_sign_out($1)', [token]));
    await leaving.done;
    const making = withConn('client', 'platform', (c) =>
      insert((t, v) => c.query(t, v) as never, rows[0] as object),
    );
    making.catch(() => {});
    expect(await still(making)).toBe('waits');
    leaving.close();
    await leaving.over;
    await expect(making).rejects.toThrow(/AUTH_HANDOFF_MISMATCH/);
    expect(await left()).toEqual([]);
  });

  it('ends all of several that were made while it waited', async () => {
    const { token, rows, left } = await around(3);
    const one = held((q) => insert(q, rows[0] as object));
    await one.done;
    const two = held((q) => insert(q, rows[1] as object));
    await two.done;
    const out = platformApi().signin_sign_out(token);
    expect(await still(out)).toBe('waits');
    one.close();
    await one.over;
    // The third comes while the sign-out still waits for the second: seen, or refused.
    const three = withConn('client', 'platform', (c) =>
      insert((t, v) => c.query(t, v) as never, rows[2] as object),
    ).then(
      () => 'made',
      (e) => String(e),
    );
    two.close();
    await two.over;
    expect(await out).toBeGreaterThanOrEqual(3);
    await three;
    expect(await left()).toEqual([]);
  });

  it('ends a sign-in that joined another while it waited', async () => {
    const mine = await around(0);
    const [a] = await sql('select browser_id from auth.session where token = $1', [mine.token]);
    const b = await signIn(appHost);
    const [row] = await sql(
      'select token, browser_id from auth.session where user_id = $1::uuid and token <> $2',
      [b.userId, mine.token],
    );
    const joining = held((q) =>
      q('select platform_api.signin_browser_join($1, $2::uuid)', [row?.token, a?.browser_id]),
    );
    await joining.done;
    const out = platformApi().signin_sign_out(String(row?.token));
    expect(await still(out)).toBe('waits');
    joining.close();
    await joining.over;
    expect(await out).toBe(2);
    expect(await mine.left()).toEqual([]);
  });
});

describe('the functions of migration 1291', () => {
  it('name nobody for a token of no session', async () => {
    for (const token of ['', '%', unique('none')]) {
      expect(await platformApi().signin_sign_out(token)).toBe(0);
    }
  });

  it('a session that names no sign-in ends alone, next to others of the person that name none', async () => {
    const who = await signIn(appHost);
    await sql('update auth.session set browser_id = null where user_id = $1::uuid', [who.userId]);
    await sql(
      `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id,
                                 support_staff_id, host)
       values (gen_random_uuid(), now() + interval '1 hour', $1, now(), $2::uuid, $3::uuid,
               gen_random_uuid(), $4)`,
      [unique('support'), who.userId, first.tenantId, first.host],
    );
    const before = (await sessionRows(who.userId)).length;
    expect(await signOut(who)).toBe(200);
    expect(await sessionRows(who.userId)).toHaveLength(before - 1);
    await sql('delete from auth.session where user_id = $1::uuid', [who.userId]);
  });

  it('a platform session that names no sign-in, made while the migration ran, begins one', async () => {
    const who = await signIn(appHost);
    await sql('update auth.session set browser_id = null where user_id = $1::uuid', [who.userId]);
    const there = await open(who, first);
    expect(await signOut(there)).toBe(200);
    expect(await alive(who)).toBe(false);
  });

  it('no ticket is handed out for a session that was signed out meanwhile', async () => {
    const who = await signIn(appHost);
    const [row] = await sql(
      'select token from auth.session where user_id = $1::uuid order by created_at desc limit 1',
      [who.userId],
    );
    const proof = { methods: ['email-code'], authenticatedAt: new Date(), remember: false };
    const make = () => handoffFrom(String(row?.token), who.userId, first.tenantId, proof);
    expect((await make())?.token).toEqual(expect.any(String));
    await platformApi().signin_sign_out(String(row?.token));
    expect(await make()).toBeNull();
  });

  it('a hand-off is linked only to a session of its own user, and only while it is unused', async () => {
    const mine = await signIn(appHost);
    const strange = await signIn(appHost, `${unique('strange')}@example.test`);
    const tokenOf = (s: Signed) =>
      decodeURIComponent(s.cookie.split('=')[1] ?? '').split('.')[0] ?? '';
    const proof = { methods: ['email-code'], authenticatedAt: new Date(), remember: false };
    const made = await platformApi().signin_handoff_create(mine.userId, first.tenantId, proof);
    expect(await platformApi().signin_handoff_from(made.id, tokenOf(strange))).toBe(false);
    expect(await platformApi().signin_handoff_from(made.id, unique('none'))).toBe(false);
    expect(await platformApi().signin_handoff_from(made.id, tokenOf(mine))).toBe(true);
    await platformApi().handoff_redeem(createHash('sha256').update(made.token).digest('hex'));
    expect(await platformApi().signin_handoff_from(made.id, tokenOf(mine))).toBe(false);
    await signOut(mine);
    await signOut(strange);
  });

  it('a session may not claim a sign-in its person does not have', async () => {
    const mine = await signIn(appHost);
    const strange = await signIn(appHost, `${unique('claim')}@example.test`);
    const [row] = await sql(
      'select browser_id from auth.session where user_id = $1::uuid limit 1',
      [mine.userId],
    );
    const claim = withConn('client', 'platform', (c) =>
      c.query(
        `select platform_api.auth_session_insert(jsonb_build_object(
           'id', gen_random_uuid(), 'token', $1::text, 'user_id', $2::uuid, 'browser_id', $3::uuid,
           'expires_at', now() + interval '1 hour', 'updated_at', now()))`,
        [unique('claim'), strange.userId, row?.browser_id],
      ),
    );
    await expect(claim).rejects.toThrow(/AUTH_HANDOFF_MISMATCH/);
    await signOut(mine);
    await signOut(strange);
  });

  it('a hand-off redeemed while the sign-out runs leaves no session, whichever is first', async () => {
    for (let round = 0; round < 12; round += 1) {
      const platform = await signIn(appHost);
      const url = await ticket(platform, first);
      const hash = createHash('sha256')
        .update(url.searchParams.get('token') as string)
        .digest('hex');
      const handoff = await platformApi().handoff_redeem(hash);
      const [out] = await Promise.allSettled([
        signOut(platform),
        createHandoffSession(
          platform.userId,
          first.tenantId,
          handoff?.id as string,
          first.host,
          auth,
        ),
      ]);
      expect(out.status).toBe('fulfilled');
      const left = await sql('select id from auth.session where user_id = $1::uuid', [
        platform.userId,
      ]);
      expect(left, `round ${round}`).toEqual([]);
    }
  }, 60_000);
});
