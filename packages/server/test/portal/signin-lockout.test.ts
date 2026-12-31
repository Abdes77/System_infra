// C-3 (T20C-F10): a stranger who knows a portal user's address asks for codes until the person's five
// of the hour are used up, and the person gets none. The start counts per network as well, inside
// the counts it already had (`portal/signin.ts`), so one network uses up three of a person's five
// and thirty of the tenant's; and a member gives the person their codes back at once
// (`portalUsers.resetSignIn`). T20C-F13: a write held up by the tenant's locks is answered as a
// refusal of the database's cap. Each case has a tenant or a portal user of its own.
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import {
  PORTAL_CODES_PER_HOUR,
  PORTAL_SIGNIN_START_PATH,
  PORTAL_SIGNIN_VERIFY_PATH,
  PORTAL_TENANT_CODES_PER_HOUR,
  portalHostFor,
} from '../../src/portal/index.ts';
import { portalApp, seedPortalUser, seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { setLimits } from './limits-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** What one network may use up in an hour: of one portal user's codes, and of the tenant's. */
const NETWORK_CODES = 3;
const NETWORK_TENANT_CODES = 30;
const RESETS_PER_HOUR = 3;
const ISSUED = 'portal.signin.code_issued';
const RESET = 'portal.user.signin_reset';
const CODE = /\b(\d{6})\b/;

const tenants: string[] = [];
const saved = {
  limit: process.env.TENANT_TX_LIMIT_MS,
  statement: process.env.TENANT_STATEMENT_TIMEOUT_MS,
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const [name, value] of [
    ['TENANT_TX_LIMIT_MS', saved.limit],
    ['TENANT_STATEMENT_TIMEOUT_MS', saved.statement],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});
afterAll(async () => {
  for (const id of tenants.splice(0)) await purgeTenant(id);
});

const address = (label = 'c3') => `${unique(label)}@example.test`;
const MANAGER: ConfigObject = {
  id: '0190f300-0000-7000-8000-000000002032',
  kind: 'role',
  key: 'x_lockout_manager',
  rev: 1,
  body: { name: { en: 'Manager' }, grants: { manageMembers: true }, rules: {} },
};
const seedActor = { userId: null, staffId: null, requestId: 'portal-lockout-seed' };

/** A tenant with a portal, and a client of the member who manages its portal users. */
async function workspace() {
  const owner = address('owner');
  const tenant = await seedTenant({ subdomain: unique('pl'), plan: 'standard', users: [owner] });
  tenants.push(tenant.tenantId);
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: [MANAGER] },
  });
  await setUserRoles(db, seedActor, tenant.users[owner] as string, [MANAGER.id]);
  await seedPortalUser({ tenantId: tenant.tenantId, email: address('first') });
  await setLimits(tenant.tenantId, { 'email.external': 1000 });
  const api = testApp().as(await signInAs(owner, tenant.host), tenant.host);
  return { tenantId: tenant.tenantId, host: portalHostFor(tenant.subdomain), api };
}
type World = Awaited<ReturnType<typeof workspace>>;

let w: World;
beforeAll(async () => {
  w = await workspace();
});

/** A portal user of `on`. */
async function person(on: World = w, status: 'invited' | 'active' | 'disabled' = 'active') {
  const email = address('person');
  const { portalUserId: id } = await seedPortalUser({ tenantId: on.tenantId, email, status });
  return { id, email };
}

const app = portalApp();
/** One start with these headers (a string: the address the proxy in front of the app wrote). */
async function start(
  email: string,
  from: string | Record<string, string>,
  on: World = w,
  api = app,
): Promise<Response> {
  return api.fetch(
    new Request(`https://${on.host}${PORTAL_SIGNIN_START_PATH}`, {
      method: 'POST',
      headers: {
        origin: `https://${on.host}`,
        'content-type': 'application/json',
        ...(typeof from === 'string' ? { 'x-forwarded-for': from } : from),
      },
      body: JSON.stringify({ email }),
    }),
  );
}
/** Starts one after another; each is answered `200`, whatever it did. */
async function starts(email: string, froms: (string | Record<string, string>)[], on: World = w) {
  for (const from of froms) expect((await start(email, from, on)).status).toBe(200);
}
/** `n` addresses, each a network of its own. */
let net = 0;
const networks = (n: number): string[] =>
  Array.from({ length: n }, () => {
    net += 1;
    return `100.64.${net >> 8}.${net & 0xff}`;
  });

const verify = (challengeId: string, code: string, on: World = w) =>
  app.as(null, on.host).post(PORTAL_SIGNIN_VERIFY_PATH, { challengeId, code });

/** The code mailed last to `email` since `since`. */
const mailed = async (email: string, since: number): Promise<string> => {
  const mails = await readFakeInboxSince(email, since);
  return mails.at(-1)?.subject.match(CODE)?.[1] ?? 'none';
};

/** One statement as the table owner, in one transaction with the tenant's setting. */
async function owned<R extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
  on: World = w,
): Promise<R[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [on.tenantId]);
      const rows = await c.query<R>(text, params);
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** The events of codes issued to a portal user, the oldest first. */
const issuedTo = (id: string, on: World = w) =>
  owned<{ id: string; payload: { portalUserId: string; network?: string } }>(
    `select id::text as id, payload from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.topic = $2 and o.payload ->> 'portalUserId' = $3
      order by o.created_at, o.id`,
    [on.tenantId, ISSUED, id],
    on,
  );
const codesOf = async (id: string, on: World = w): Promise<number> =>
  (await issuedTo(id, on)).length;

/** Moves an event into the past; both tables, as either may hold it. */
async function aged(eventId: string, minutes: number, on: World = w): Promise<void> {
  for (const table of ['tenant.outbox', 'tenant.outbox_v2']) {
    await owned(
      `update ${table} set created_at = now() - make_interval(mins => $3)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [on.tenantId, eventId, minutes],
      on,
    );
  }
}

const reset = (id: string, on: World = w) => on.api.call('portalUsers.resetSignIn', { id });

describe('the codes one network may use up', () => {
  it('five starts of one network leave the person a code, which signs them in', async () => {
    const p = await person();
    await starts(p.email, Array(5).fill('198.51.100.7'));
    expect(await codesOf(p.id)).toBe(NETWORK_CODES);
    const since = Date.now();
    const res = await start(p.email, '203.0.113.9');
    const { challengeId } = (await res.json()) as { challengeId: string };
    expect(await codesOf(p.id)).toBe(NETWORK_CODES + 1);
    expect((await verify(challengeId, await mailed(p.email, since))).status).toBe(200);
  });

  it('the count slides: three codes of the last 60 minutes, whenever they were issued', async () => {
    const p = await person();
    const [from] = networks(1) as [string];
    await starts(p.email, [from, from, from]);
    const [oldest] = await issuedTo(p.id);
    await aged(oldest?.id as string, 59);
    await starts(p.email, [from]);
    expect(await codesOf(p.id)).toBe(3);
    // Out of the hour: its place is free again, and only its place.
    await aged(oldest?.id as string, 61);
    await starts(p.email, [from, from]);
    expect(await codesOf(p.id)).toBe(4);
  });

  it('a client cannot choose its network: what it writes itself, an address of its own /64 or another spelling is the same one', async () => {
    const forged = await person();
    await starts(
      forged.email,
      networks(5).map((own) => ({ 'x-forwarded-for': `${own}, 198.51.100.21`, 'x-real-ip': own })),
    );
    expect(await codesOf(forged.id)).toBe(NETWORK_CODES);

    const v6 = await person();
    await starts(v6.email, [
      '2001:db8:5:6::1',
      '2001:db8:5:6::2',
      '2001:0DB8:5:6:ffff::3',
      '2001:db8:5:6:1:2:3:4',
    ]);
    expect(await codesOf(v6.id)).toBe(NETWORK_CODES);
    // The control: the next /64 is another network.
    await starts(v6.email, ['2001:db8:5:7::1']);
    expect(await codesOf(v6.id)).toBe(NETWORK_CODES + 1);

    const mapped = await person();
    await starts(mapped.email, [
      '198.51.100.22',
      '::ffff:198.51.100.22',
      '::ffff:c633:6416',
      '198.51.100.22',
    ]);
    expect(await codesOf(mapped.id)).toBe(NETWORK_CODES);
  });

  it('one network, many people: thirty codes, and another network still gets its own', async () => {
    const on = await workspace();
    const people = await Promise.all(Array.from({ length: 11 }, () => person(on)));
    const total = async () =>
      (await Promise.all(people.map((p) => codesOf(p.id, on)))).reduce((a, b) => a + b, 0);
    for (const p of people.slice(0, 10)) {
      await starts(p.email, Array(3).fill('198.51.100.30'), on);
    }
    expect(await total()).toBe(NETWORK_TENANT_CODES);
    const last = people[10] as { id: string; email: string };
    await starts(last.email, ['198.51.100.30'], on);
    expect(await total()).toBe(NETWORK_TENANT_CODES);
    await starts(last.email, ['203.0.113.30'], on);
    expect(await codesOf(last.id, on)).toBe(1);
  });

  it('two starts of one network at once at two codes issue one more', async () => {
    const p = await person();
    const [from] = networks(1) as [string];
    await starts(p.email, [from, from]);
    const answers = await Promise.all([start(p.email, from), start(p.email, from)]);
    expect(answers.map((a) => a.status)).toEqual([200, 200]);
    expect(await codesOf(p.id)).toBe(NETWORK_CODES);
  });

  it('the count is taken under the lock: what was issued while a start waited for it counts', async () => {
    const p = await person();
    const [from] = networks(1) as [string];
    await starts(p.email, [from, from, from]);
    const events = (await issuedTo(p.id)).map((e) => e.id);
    for (const id of events) await aged(id, 61);
    // The holder of the settings row's lock brings the three back into the hour, then lets go.
    const waiting = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
      await c.query('select 1 from tenant.portal_settings where tenant_id = $1::uuid for update', [
        w.tenantId,
      ]);
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      const asked = start(p.email, from);
      await vi.waitFor(
        async () => {
          const [found] = await withConn('migrator', 'tenant', (d) =>
            d.query<{ n: number }>(
              'select count(*)::int as n from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))',
              [me?.pid],
            ),
          );
          expect(found?.n).toBeGreaterThan(0);
        },
        { timeout: 5000, interval: 25 },
      );
      for (const table of ['tenant.outbox', 'tenant.outbox_v2']) {
        await c.query(
          `update ${table} set created_at = now() where tenant_id = $1::uuid and id = any($2::uuid[])`,
          [w.tenantId, events],
        );
      }
      await c.query('commit');
      return asked;
    });
    expect(waiting.status).toBe(200);
    expect(await codesOf(p.id)).toBe(NETWORK_CODES);
  });

  it('a person refused for the network is answered as anybody else, and nothing is logged', async () => {
    const [from] = networks(1) as [string];
    const spent = await person();
    const off = await person(w, 'disabled');
    await starts(spent.email, [from, from, from]);
    const waits: number[] = [];
    const floored = portalApp({ startMinMs: 60_000, sleep: async (ms) => void waits.push(ms) });
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const seen: unknown[] = [];
    for (const email of [spent.email, address('nobody'), off.email]) {
      waits.length = 0;
      const res = await start(email, from, w, floored);
      seen.push({
        status: res.status,
        headers: [...res.headers.keys()].sort(),
        keys: Object.keys((await res.json()) as object),
        waits: waits.length,
      });
    }
    expect(seen[0]).toMatchObject({ status: 200, keys: ['challengeId'], waits: 1 });
    expect(seen).toEqual([seen[0], seen[0], seen[0]]);
    for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    expect(await codesOf(spent.id)).toBe(NETWORK_CODES);
  });

  it('keeps no address: the event holds a tag of four digits, another one in another tenant', async () => {
    const on = await workspace();
    const from = '198.51.100.40';
    const [here, there] = [await person(), await person(on)];
    await starts(here.email, [from]);
    await starts(there.email, [from], on);
    const [a] = await issuedTo(here.id);
    const [b] = await issuedTo(there.id, on);
    expect(a?.payload).toEqual({
      portalUserId: here.id,
      network: expect.stringMatching(/^[0-9a-f]{4}$/),
    });
    expect(b?.payload.network).toMatch(/^[0-9a-f]{4}$/);
    expect(b?.payload.network).not.toBe(a?.payload.network);
    const audit = await owned<{ detail: unknown }>(
      `select detail from ${AUDIT_LOG_SOURCE} a where object_id = $1`,
      [here.id],
    );
    expect(audit).toEqual([{ detail: { portalUserId: here.id } }]);
  });

  it('on a host that knows no address of the client, such starts are counted together and it is said', async () => {
    const p = await person();
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    // A local run or a software test has no proxy in front of it: not counted by network.
    await starts(p.email, [{}]);
    expect((await issuedTo(p.id))[0]?.payload).toEqual({ portalUserId: p.id });
    expect(said).not.toHaveBeenCalled();

    vi.stubEnv('NODE_ENV', 'production');
    const q = await person();
    await starts(q.email, [{}, { 'x-real-ip': '198.51.100.50' }, {}, {}]);
    expect(await codesOf(q.id)).toBe(NETWORK_CODES);
    const lines = said.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('client_address_missing');
    expect(lines[0]).not.toContain(q.email);
    expect(lines[0]).not.toContain('198.51.100.50');
  });
});

describe('a member gives a portal user their codes back', () => {
  it('several networks use up the five; the reset frees the person at once and ends the open codes, not the sessions', async () => {
    const p = await person();
    const own = Date.now();
    const signedIn = (await (await start(p.email, '203.0.113.60')).json()) as {
      challengeId: string;
    };
    expect((await verify(signedIn.challengeId, await mailed(p.email, own))).status).toBe(200);
    await starts(p.email, networks(3));
    const since = Date.now();
    const strangers = (await (await start(p.email, networks(1)[0] as string)).json()) as {
      challengeId: string;
    };
    const theirs = await mailed(p.email, since);
    expect(await codesOf(p.id)).toBe(PORTAL_CODES_PER_HOUR);
    await starts(p.email, networks(1));
    expect(await codesOf(p.id)).toBe(PORTAL_CODES_PER_HOUR);

    const res = await reset(p.id);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ reset: true });
    const dead = await verify(strangers.challengeId, theirs);
    expect([dead.status, ((await dead.json()) as { code: string }).code]).toEqual([
      400,
      'CODE_INVALID',
    ]);
    const [sessions] = await owned<{ n: number }>(
      'select count(*)::int as n from tenant.portal_sessions where portal_user_id = $1::uuid',
      [p.id],
    );
    expect(sessions?.n).toBe(1);

    const again = Date.now();
    const { challengeId } = (await (await start(p.email, '203.0.113.61')).json()) as {
      challengeId: string;
    };
    expect((await verify(challengeId, await mailed(p.email, again))).status).toBe(200);
  });

  it('gives five more, and nothing round it an eleventh', async () => {
    const p = await person();
    await starts(p.email, networks(6));
    expect((await reset(p.id)).status).toBe(200);
    await starts(p.email, networks(6));
    expect(await codesOf(p.id)).toBe(2 * PORTAL_CODES_PER_HOUR);
    for (const status of ['disable', 'enable'] as const) {
      expect((await w.api.call(`portalUsers.${status}`, { id: p.id })).status).toBe(200);
    }
    await starts(p.email, networks(1));
    for (const [version, email] of [address('moved'), p.email].entries()) {
      const res = await w.api.call('portalUsers.update', { id: p.id, version: version + 3, email });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }
    await starts(p.email, networks(1));
    expect(await codesOf(p.id)).toBe(2 * PORTAL_CODES_PER_HOUR);
  });

  it('gives a network three more of the person, and no more of the tenant', async () => {
    const p = await person();
    const [from] = networks(1) as [string];
    await starts(p.email, Array(4).fill(from));
    expect((await reset(p.id)).status).toBe(200);
    await starts(p.email, Array(4).fill(from));
    expect(await codesOf(p.id)).toBe(2 * NETWORK_CODES);

    const on = await workspace();
    const people = await Promise.all(Array.from({ length: 11 }, () => person(on)));
    for (const q of people.slice(0, 10)) await starts(q.email, Array(3).fill('198.51.100.70'), on);
    const last = people[10] as { id: string; email: string };
    expect((await reset(last.id, on)).status).toBe(200);
    await starts(last.email, ['198.51.100.70'], on);
    expect(await codesOf(last.id, on)).toBe(0);
  });

  it("gives no more of the tenant's two hundred", async () => {
    const on = await workspace();
    const [other, p] = [await person(on), await person(on)];
    await starts(other.email, networks(1), on);
    const [event] = await issuedTo(other.id, on);
    // Copies of that event, as if other networks had asked for other people.
    const ids = Array.from({ length: PORTAL_TENANT_CODES_PER_HOUR - 2 }, () => newId());
    for (const table of ['tenant.outbox', 'tenant.outbox_v2']) {
      await owned(
        `insert into ${table}
         select (jsonb_populate_record(o, jsonb_build_object('id', x.id,
                   'payload', jsonb_build_object('portalUserId', x.id)))).*
           from ${table} o, unnest($3::uuid[]) as x(id)
          where o.tenant_id = $1::uuid and o.id = $2::uuid`,
        [on.tenantId, event?.id, ids],
        on,
      );
    }
    expect((await reset(p.id, on)).status).toBe(200);
    // The last of the two hundred, then none.
    await starts(p.email, networks(2), on);
    expect(await codesOf(p.id, on)).toBe(1);
  });

  it('works three times in an hour, also when asked at once; the refusal says so', async () => {
    const p = await person();
    const answers = await Promise.all(Array.from({ length: 5 }, () => reset(p.id)));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 200, 200, 422, 422]);
    for (const refused of [...answers.filter((a) => a.status === 422), await reset(p.id)]) {
      expect(refused.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'id', code: 'rate_limited' }] },
      });
    }
    const events = await owned<{ payload: unknown }>(
      `select payload from ${OUTBOX_SOURCE} o where o.topic = $1 and o.payload ->> 'portalUserId' = $2`,
      [RESET, p.id],
    );
    expect(events).toEqual(Array(RESETS_PER_HOUR).fill({ payload: { portalUserId: p.id } }));
    const audit = await owned<{ action: string; detail: unknown }>(
      `select action, detail from ${AUDIT_LOG_SOURCE} a where object_id = $1`,
      [p.id],
    );
    expect(audit).toEqual(
      Array(RESETS_PER_HOUR).fill({ action: RESET, detail: { portalUserId: p.id } }),
    );
  });

  it('a start that waited while a reset was saved still counts afterwards', async () => {
    const p = await person();
    await starts(p.email, networks(PORTAL_CODES_PER_HOUR - 1));
    let waiting: Promise<Response> | undefined;
    // The reset, written by hand to hold the person's row until the start is behind it.
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
        await c.query(
          'select 1 from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid for update',
          [w.tenantId, p.id],
        );
        waiting = start(p.email, networks(1)[0] as string);
        await vi.waitFor(
          async () => {
            const [row] = await c.query<{ n: number }>(
              `select count(*)::int as n from pg_stat_activity
                where pg_backend_pid() = any(pg_blocking_pids(pid))`,
            );
            expect(row?.n).toBe(1);
          },
          { timeout: 3000, interval: 10 },
        );
        await c.query(
          'delete from tenant.portal_codes where tenant_id = $1::uuid and portal_user_id = $2::uuid',
          [w.tenantId, p.id],
        );
        await c.query(
          `insert into tenant.outbox_v2 (tenant_id, id, topic, payload, created_at, processed_at)
           values ($1::uuid, $2::uuid, $3, $4::jsonb, clock_timestamp(), now())`,
          [w.tenantId, newId(), RESET, JSON.stringify({ portalUserId: p.id })],
        );
        await c.query('commit');
      } catch (error) {
        await c.query('rollback');
        throw error;
      }
    });
    expect((await waiting)?.status).toBe(200);
    expect(await codesOf(p.id)).toBe(PORTAL_CODES_PER_HOUR);
    for (const status of ['disable', 'enable'] as const) {
      expect((await w.api.call(`portalUsers.${status}`, { id: p.id })).status).toBe(200);
    }
    await starts(p.email, networks(PORTAL_CODES_PER_HOUR));
    // Emptied again, so the events alone are left to count: ten, not eleven.
    for (const status of ['disable', 'enable'] as const) {
      expect((await w.api.call(`portalUsers.${status}`, { id: p.id })).status).toBe(200);
    }
    await starts(p.email, networks(2));
    expect(await codesOf(p.id)).toBe(2 * PORTAL_CODES_PER_HOUR);
  });

  it("another tenant's portal user and one that is nobody's are not found", async () => {
    const on = await workspace();
    const theirs = await person(on);
    for (const id of [theirs.id, newId()]) expect((await reset(id)).status).toBe(404);
  });
});

describe('a tenant whose locks are held (T20C-F13)', () => {
  it('a start and a verify that ran out of time waiting are answered as while the tenant is busy, for everybody alike, and not reported', async () => {
    const p = await person();
    const report = vi.fn();
    const api = portalApp({ reportError: report });
    const since = Date.now();
    const real = (await (await start(p.email, networks(1)[0] as string)).json()) as {
      challengeId: string;
    };
    const code = await mailed(p.email, since);
    process.env.TENANT_TX_LIMIT_MS = '0';
    process.env.TENANT_STATEMENT_TIMEOUT_MS = '300';
    const seen = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          `select pg_advisory_xact_lock(hashtextextended('erp:hosting:' || $1::uuid::text, 0))`,
          [w.tenantId],
        );
        const out: { status: number; keys: string[] }[] = [];
        for (const email of [p.email, address('nobody')]) {
          const res = await start(email, networks(1)[0] as string, w, api);
          out.push({ status: res.status, keys: Object.keys((await res.json()) as object) });
        }
        for (const challengeId of [real.challengeId, newId()]) {
          const res = await api
            .as(null, w.host)
            .post(PORTAL_SIGNIN_VERIFY_PATH, { challengeId, code });
          out.push({ status: res.status, keys: Object.keys((await res.json()) as object) });
        }
        return out;
      } finally {
        await c.query('rollback');
      }
    });
    expect(seen).toEqual([
      { status: 200, keys: ['challengeId'] },
      { status: 200, keys: ['challengeId'] },
      { status: 400, keys: ['code', 'message'] },
      { status: 400, keys: ['code', 'message'] },
    ]);
    expect(report).not.toHaveBeenCalled();
    delete process.env.TENANT_TX_LIMIT_MS;
    delete process.env.TENANT_STATEMENT_TIMEOUT_MS;
    // No try was counted and no code spent: the same code works once the tenant is free.
    expect(await codesOf(p.id)).toBe(1);
    expect((await verify(real.challengeId, code)).status).toBe(200);
  });
});
