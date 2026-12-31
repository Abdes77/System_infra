// TENANT_MOVING on the portal API (docs/design/part-30.md 2.4 and 4.1; review of the TS6A merge of
// main, which brought the portal in): the portal's transactions pass `hosting.enter` like the
// member API's, so a portal request its tenant's database refuses (`read_only` for a write,
// `incoming`, `restored`, `moved`) answers `503 TENANT_MOVING` with `{ retryAfterSeconds: 30 }` and
// `Retry-After: 30`, never a 500 and never reported, whether the refusal met the session read
// (outside a handler), a sign-in route or a handler; a `DatabaseMismatchError` stays the internal
// error, is reported and writes the one `db.mismatch` line. The sign-in start and verify answer that
// refusal alike for a known and an unknown address or challenge (status, body, headers, the time
// floor), also when the state changes while the request runs (review repair F1). Each case sets the
// hosting row of this file's tenant only and removes it afterwards.
import { createHash } from 'node:crypto';
import {
  DatabaseMismatchError,
  OUTBOX_SOURCE,
  TenantMovedError,
  TenantMovingError,
  TenantNotHostedError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import type { Router } from '@orpc/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { rateKey } from '../../src/limits/rate.ts';
import type { PortalContext } from '../../src/portal/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalProcedures } from '../../src/portal/procedures.ts';
import { portalImpl } from '../../src/portal/rpc.ts';
import { PORTAL_CODES_PER_HOUR, PORTAL_START_MIN_MS } from '../../src/portal/signin.ts';
import { portalApp, portalSignIn, seedPortalUser, type TestSession } from '../../src/testing.ts';
import { stillBuckets } from './limits-support.ts';

let tenantId = '';
let host = '';
let email = '';
let portalUserId = '';
let session: TestSession;

beforeAll(async () => {
  const tenant = await createTestTenant();
  tenantId = tenant.tenantId;
  email = `visitor-${newId().slice(-10)}@portal-moving.test`;
  ({ portalUserId } = await seedPortalUser({ tenantId, email, name: 'Visitor' }));
  host = portalHostFor(tenant.subdomain);
  session = await portalSignIn(email, host);
});

/** Sets the hosting row of the file's tenant (null removes it), as the move tools do. */
async function setState(state: string | null, movedTo: string | null = null): Promise<void> {
  await withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [tenantId, state, movedTo]),
  );
}

afterEach(async () => {
  vi.restoreAllMocks();
  await setState(null);
});

afterAll(async () => {
  await setState(null);
  if (tenantId) await purgeTenant(tenantId);
});

function post(
  app: ReturnType<typeof portalApp>,
  path: string,
  body: unknown,
  cookie: string | null = session.cookie,
): Promise<Response> {
  return app.fetch(
    new Request(`https://${host}${path}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        ...(cookie === null ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    }),
  );
}

const me = (app: ReturnType<typeof portalApp>): Promise<Response> =>
  post(app, '/api/rpc/portal/me', {});

async function expectMoving(res: Response): Promise<void> {
  const text = await res.text();
  expect(res.status, text).toBe(503);
  expect(res.headers.get('retry-after')).toBe('30');
  // Never cached: `no-store` outside a handler, the portal's `private, no-store` inside one.
  expect(res.headers.get('cache-control')).toMatch(/(^|, )no-store$/);
  const body = JSON.parse(text) as { json: { code: string; defined: boolean; data: unknown } };
  expect(body.json.code).toBe('TENANT_MOVING');
  expect(body.json.defined).toBe(true);
  expect(body.json.data).toEqual({ retryAfterSeconds: 30 });
  // Nothing of the tenant's databases is in the answer.
  expect(text).not.toMatch(/database|main|elsewhere/i);
}

describe('a portal request its tenant database refuses', () => {
  it('answers TENANT_MOVING when the session read is refused (restored, incoming, moved), not reported', async () => {
    const report = vi.fn();
    const app = portalApp({ reportError: report });
    // The first call reads the runtime and the settings, which the app then keeps.
    expect((await me(app)).status).toBe(200);
    for (const [state, movedTo] of [
      ['restored', null],
      ['incoming', null],
      ['moved', 'elsewhere'],
    ] as const) {
      await setState(state, movedTo);
      await expectMoving(await me(app));
    }
    expect(report).not.toHaveBeenCalled();
    // Served again once the database serves the tenant.
    await setState(null);
    expect((await me(app)).status).toBe(200);
  });

  it('read_only: a read is answered, a sign-in start (a write, outside the procedures) is TENANT_MOVING', async () => {
    const report = vi.fn();
    const app = portalApp({ reportError: report });
    expect((await me(app)).status).toBe(200);
    await setState('read_only');
    const read = await me(app);
    expect(read.status, await read.clone().text()).toBe(200);
    expect(read.headers.get('retry-after')).toBeNull();
    // The start issues a code for a known address: one commitChange, refused by the database.
    await expectMoving(await post(app, '/api/portal/signin/start', { email }, null));
    expect(report).not.toHaveBeenCalled();
  });

  it('answers TENANT_MOVING for a refusal thrown inside a handler, in all three kinds', async () => {
    const report = vi.fn();
    let mode: 'moved' | 'moving' | 'not_hosted' = 'moved';
    const router = portalImpl.router({
      portal: {
        ...portalProcedures,
        me: portalImpl.portal.me.handler(async () => {
          if (mode === 'moved') throw new TenantMovedError(tenantId, 'a', 'b');
          if (mode === 'moving') throw new TenantMovingError(tenantId, 'a');
          throw new TenantNotHostedError(tenantId, 'a');
        }),
      },
    });
    const app = portalApp({
      reportError: report,
      router: router as unknown as Router<never, PortalContext>,
    });
    for (mode of ['moved', 'moving', 'not_hosted'] as const) {
      await expectMoving(await me(app));
    }
    expect(report).not.toHaveBeenCalled();
  });

  it('keeps a database mismatch the internal error, reported once, with one log line of ids', async () => {
    const report = vi.fn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const router = portalImpl.router({
      portal: {
        ...portalProcedures,
        me: portalImpl.portal.me.handler(async () => {
          throw new DatabaseMismatchError('routed-db', 'own-db');
        }),
      },
    });
    const app = portalApp({
      reportError: report,
      router: router as unknown as Router<never, PortalContext>,
    });
    const res = await me(app);
    expect(res.status).toBe(500);
    expect(res.headers.get('retry-after')).toBeNull();
    expect(await res.text()).not.toMatch(/routed-db|own-db/);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0]?.[0]).toBeInstanceOf(DatabaseMismatchError);
    const lines = log.mock.calls.map((call) => call.join(' ')).filter((l) => l.startsWith('db.'));
    expect(lines).toEqual(['db.mismatch {"routed":"routed-db","own":"own-db"}']);
  });
});

describe('a sign-out of a tenant that is moving', () => {
  const SIGN_OUT = '/api/portal/signout';
  // It ends its session ahead of every other refusal (signout.test.ts); this one it cannot.
  it.each([
    ['read_only', null],
    ['restored', null],
    ['incoming', null],
    ['moved', 'elsewhere'],
  ] as const)(
    '%s: is never said to be done, and ends the session once the tenant is served again',
    async (state, movedTo) => {
      const address = `leaver-${newId().slice(-10)}@portal-moving.test`;
      await seedPortalUser({ tenantId, email: address, name: 'Leaver' });
      const { cookie } = await portalSignIn(address, host);
      const report = vi.fn();
      const app = portalApp({ reportError: report });
      const own = async () => (await post(app, '/api/rpc/portal/me', {}, cookie)).status;
      expect(await own()).toBe(200);

      await setState(state, movedTo);
      const refused = await post(app, SIGN_OUT, {}, cookie);
      expect(refused.headers.getSetCookie()).toEqual([]);
      await expectMoving(refused);
      expect(report).not.toHaveBeenCalled();

      await setState(null);
      expect(await own()).toBe(200);
      const done = await post(app, SIGN_OUT, {}, cookie);
      expect(done.status, await done.clone().text()).toBe(200);
      expect(done.headers.getSetCookie()[0]).toMatch(/^erp_portal=;.*Max-Age=0/);
      expect(await own()).toBe(401);
    },
  );
});

const START = '/api/portal/signin/start';
const VERIFY = '/api/portal/signin/verify';
const RIGHT = '246810';
const WRONG = '135790';
const unknownAddress = () => `nobody-${newId().slice(-10)}@portal-moving.test`;

type Conn = Parameters<Parameters<typeof withConn>[2]>[0];

/** `fn` in one transaction of the migrator with the file's tenant set. */
const asOwner = <T>(fn: (c: Conn) => Promise<T>): Promise<T> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const result = await fn(c);
      await c.query('commit');
      return result;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });

/** Plants a code row of `userId`, valid 10 minutes, whose right code is `RIGHT`. */
async function plant(userId: string): Promise<string> {
  const id = newId();
  await asOwner((c) =>
    c.query(
      `insert into tenant.portal_codes (tenant_id, id, portal_user_id, code_hash, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4, now() + interval '10 minutes')`,
      [tenantId, id, userId, createHash('sha256').update(`${id}:${RIGHT}`).digest('hex')],
    ),
  );
  return id;
}

/** The tenant's code rows with their tries, its sessions and its portal audit rows. */
const written = () =>
  asOwner(async (c) => {
    const codes = await c.query(
      `select id::text, attempts, used_at from tenant.portal_codes
        where tenant_id = $1::uuid order by id`,
      [tenantId],
    );
    const sessions = await c.query(
      'select id::text from tenant.portal_sessions where tenant_id = $1::uuid order by id',
      [tenantId],
    );
    const events = await c.query(
      `select count(*)::int as n from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and topic like 'portal.%'`,
      [tenantId],
    );
    return { codes, sessions, events };
  });

/** Everything a client sees of an answer but its own request id. */
async function seenOf(res: Response) {
  const headers = [...res.headers.entries()].filter(([name]) => name !== 'x-request-id').sort();
  return { status: res.status, headers, body: await res.text() };
}

/**
 * An app whose floor is the production one and whose waits are written down, not waited. Its request
 * bucket never moves, so the `RateLimit-*` headers (T20C) of two requests can be compared.
 */
function flooredApp() {
  const waits: number[] = [];
  const { store, hits } = stillBuckets();
  const report = vi.fn();
  const app = portalApp({
    reportError: report,
    startMinMs: PORTAL_START_MIN_MS,
    sleep: async (ms) => void waits.push(ms),
    rateStore: store,
  });
  return { app, waits, report, hits };
}

/**
 * Sets the state as a move does: under the tenant's exclusive hosting lock, once `sending`'s
 * request waits for it. A write of the tenant waits there, inside its own transaction and before
 * anything of the tenant is read; a request that was answered without waiting fails the case.
 */
async function flipWhileWaiting(state: string, sending: () => Promise<Response>) {
  let pending: Promise<Response> | undefined;
  await asOwner(async (c) => {
    await c.query(
      `select pg_advisory_xact_lock(hashtextextended('erp:hosting:' || $1::uuid::text, 0))`,
      [tenantId],
    );
    const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
    let answered = false;
    pending = sending();
    pending.then(
      () => {
        answered = true;
      },
      () => {},
    );
    for (let i = 0; ; i += 1) {
      const [row] = await c.query<{ n: number }>(
        'select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
        [me?.pid],
      );
      if ((row?.n ?? 0) > 0) break;
      if (answered || i >= 300) throw new Error('the request never waited for the move');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await c.query('select hosting.set_state($1::uuid, $2::text, null)', [tenantId, state]);
  });
  return pending as Promise<Response>;
}

describe('the sign-in of a tenant that is moving tells nothing about an address', () => {
  // What a visitor may send: each pair is one a portal user stands behind and one nobody does.
  let throttled = '';
  let challenge = '';
  let requests: [string, string, () => unknown][] = [];

  beforeAll(async () => {
    throttled = `throttled-${newId().slice(-10)}@portal-moving.test`;
    const other = await seedPortalUser({ tenantId, email: throttled, name: 'Throttled' });
    for (let i = 0; i < PORTAL_CODES_PER_HOUR; i += 1) await plant(other.portalUserId);
    challenge = await plant(portalUserId);
    requests = [
      ['start, unknown address', START, () => ({ email: unknownAddress() })],
      ['start, known address', START, () => ({ email })],
      ['start, known address over its limit', START, () => ({ email: throttled })],
      ['start, address the database cannot hold', START, () => ({ email: `${email}\u0000` })],
      ['verify, invented challenge', VERIFY, () => ({ challengeId: newId(), code: RIGHT })],
      [
        'verify, real challenge, right code',
        VERIFY,
        () => ({ challengeId: challenge, code: RIGHT }),
      ],
      [
        'verify, real challenge, wrong code',
        VERIFY,
        () => ({ challengeId: challenge, code: WRONG }),
      ],
    ];
  });

  it.each([
    ['read_only', null],
    ['restored', null],
    ['incoming', null],
    ['moved', 'elsewhere'],
  ] as const)(
    '%s: every well-formed start and verify gets the same 503 after the floor and writes nothing',
    async (state, movedTo) => {
      const { app, waits, report, hits } = flooredApp();
      expect((await me(app)).status).toBe(200);
      const before = await written();
      await setState(state, movedTo);
      const answers: [string, unknown][] = [];
      for (const [what, path, body] of requests) {
        waits.length = 0;
        hits.length = 0;
        const began = performance.now();
        const res = await post(app, path, body(), null);
        const elapsed = performance.now() - began;
        await expectMoving(res.clone());
        answers.push([what, await seenOf(res)]);
        expect([what, waits.length, hits]).toEqual([what, 1, [rateKey(tenantId)]]);
        const [wait] = waits as [number];
        expect(wait).toBeLessThanOrEqual(PORTAL_START_MIN_MS);
        expect(wait).toBeGreaterThanOrEqual(PORTAL_START_MIN_MS - elapsed);
      }
      const [, first] = answers[0] as [string, unknown];
      expect(answers).toEqual(answers.map(([what]) => [what, first]));
      expect(report).not.toHaveBeenCalled();
      expect(await written()).toEqual(before);
      // A malformed request is answered as in any other state, whatever stands behind it.
      expect((await post(app, START, { email: 5 }, null)).status).toBe(400);
      for (const id of [challenge, newId()]) {
        expect((await post(app, VERIFY, { challengeId: id, code: '1' }, null)).status).toBe(400);
      }
    },
  );

  it('a window that opens while the request runs refuses a known and an unknown address alike', async () => {
    const { app, waits, report, hits } = flooredApp();
    expect((await me(app)).status).toBe(200);
    const before = await written();
    const answers: [string, unknown][] = [];
    for (const [what, path, body] of requests) {
      await setState(null);
      waits.length = 0;
      hits.length = 0;
      const res = await flipWhileWaiting('read_only', () => post(app, path, body(), null));
      await expectMoving(res.clone());
      answers.push([what, await seenOf(res)]);
      expect([what, waits.length, hits]).toEqual([what, 1, [rateKey(tenantId)]]);
    }
    const [, first] = answers[0] as [string, unknown];
    expect(answers).toEqual(answers.map(([what]) => [what, first]));
    expect(report).not.toHaveBeenCalled();
    expect(await written()).toEqual(before);
  });

  it('once the window is over the refused challenge still signs in, with all its tries', async () => {
    const app = portalApp();
    await setState('read_only');
    await expectMoving(await post(app, VERIFY, { challengeId: challenge, code: RIGHT }, null));
    await setState(null);
    const res = await post(app, VERIFY, { challengeId: challenge, code: RIGHT }, null);
    expect(res.status, await res.clone().text()).toBe(200);
    const { codes } = await written();
    expect(codes.find((row) => row.id === challenge)).toMatchObject({ attempts: 1 });
  });
});
