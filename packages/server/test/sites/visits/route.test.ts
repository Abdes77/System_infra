// `POST /_s/v` through the site app (step TWS3S07, packages/server/src/sites/visits/route.ts;
// autobuild/SPEC.md Q45.303, Q45.305, Q45.311, Q45.318): what is written, what is let go with the same
// 204, what is refused, the limits of a visitor, of networks and of a site, a withdrawal between the
// reader's memory and the write, and what a row holds. Made-up people under `.example.test`. Tenants
// of this file only.
import { insertBeacon, TenantBusyError } from '@erp/db';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { ANSWER_COOKIE, VISITOR_COOKIE } from '@erp/site';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { routes as appRoutes } from '../../../../../apps/site/server/routes/index.ts';
import { createSiteApp } from '../../../src/sites/app.ts';
import { standingOf, type VisitorStanding } from '../../../src/sites/consent/visitors.ts';
import type { SiteRoute } from '../../../src/sites/serve.ts';
import { visitRoutes } from '../../../src/sites/visits/route.ts';
import { addVisitor, dropVisitor, newToken } from '../consent/support.ts';
import { ask, example, type Online, onlineSite, ownName, SITES } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import {
  chooseUnpaid,
  nameSite,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
  setStatus,
} from '../support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const FROM = '/offer?utm_source=paper&gclid=Click987';
const CUT = '/offer?utm_source=paper';
const ADDRESS = '203.0.113.77';
const NOW = Date.parse('2026-12-14T10:00:05Z');

let site: Online;
/** Another site of the same company, and a site of another with the very same id. */
let sister: Online;
let other: Online;
let own: string;

beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  site = await onlineSite(example('consultancy'));
  sister = await onlineSite(example('restaurant'), { t: site.t });
  const theirs = await createTestTenant();
  await setFeatures(theirs.tenantId, { 'sites.core': true });
  other = await onlineSite(example('craftsman'), { t: theirs, siteId: site.siteId });
  for (const at of [site, other]) await setFeatures(at.t.tenantId, { 'sites.tracking': true });
  own = await nameSite(site.t.tenantId, site.siteId, ownName(), 'custom');
});
afterAll(async () => {
  await removeUnpaidChoices();
  await removeSiteNames();
  for (const one of [site, other]) await purgeTenant(one.t.tenantId);
});

type Deps = NonNullable<Parameters<typeof visitRoutes>[0]>;
const appOf = (deps: Deps = {}, routes?: readonly SiteRoute[]) =>
  createSiteApp({
    routes: routes ?? visitRoutes({ now: () => NOW, ...deps }),
    now: () => NOW,
    reportError: (error) => {
      throw error;
    },
  });
type App = ReturnType<typeof appOf>;

interface Send {
  token?: string | null;
  at?: Online;
  host?: string;
  ip?: string;
  headers?: Record<string, string | null>;
  method?: string;
}

const message = (
  over: Record<string, string | string[] | undefined> = {},
  at: Online = site,
): string => {
  const body = new URLSearchParams();
  const all = { v: at.versionId, p: 'home', e: ['view'], ...over };
  for (const [name, value] of Object.entries(all)) {
    for (const one of [value].flat()) if (one !== undefined) body.append(name, one);
  }
  return String(body);
};

function send(
  app: App,
  body: string | Uint8Array<ArrayBuffer> | ReadableStream,
  { token = null, at = site, host = at.host, ip = ADDRESS, headers = {}, method }: Send = {},
): Promise<Response> {
  const all: Record<string, string> = {};
  for (const [name, value] of Object.entries({
    'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
    origin: `https://${host}`,
    'x-forwarded-for': ip,
    'x-vercel-ip-country': 'US',
    cookie: token === null ? null : `${VISITOR_COOKIE}=${token}`,
    ...headers,
  })) {
    if (value !== null) all[name] = value;
  }
  return ask(app, `https://${host}/_s/v`, {
    method: method ?? 'POST',
    headers: all,
    ...(method === 'GET' ? {} : { body, duplex: 'half' }),
  } as RequestInit);
}

interface Row {
  site_id: string;
  visitor_id: string;
  version_id: string;
  page_key: string;
  at: Date;
  events: string[];
  source: { from: string | null; ref: string | null } | null;
  whole: string;
}
const rows = (at: Online, visitorId?: string): Promise<Row[]> =>
  rowsOf<Row>(
    at.t,
    `select site_id::text, visitor_id::text, version_id::text, page_key, at, events, source,
        to_jsonb(b)::text as whole
       from tenant.site_beacons b
      where tenant_id = $1::uuid and ($2::uuid is null or visitor_id = $2::uuid)
      order by id`,
    [at.t.tenantId, visitorId ?? null],
  );

/** Status, body and cookies of an answer. */
const told = async (response: Response) => ({
  status: response.status,
  body: await response.text(),
  cookies: response.headers.getSetCookie(),
});
const TAKEN = { status: 204, body: '', cookies: [] };
const bare = (status: number) => ({ status, body: '', cookies: [] });
/** What ends a visitor's cookie and sets the refusal. */
const GONE = {
  status: 204,
  body: '',
  cookies: [
    `${ANSWER_COOKIE}=1.20261214.none.no; Max-Age=34560000; Path=/; Secure; SameSite=Lax`,
    `${VISITOR_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`,
  ],
};

describe('a page view of a visitor', () => {
  it('is one row with ids, events, the server time and the source, by the app of the sites', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId);
    const app = appOf({}, appRoutes);
    const e = ['view', 'seen:hero', 'nonsense', 'depth:100'];
    const ref = 'https://maria:secret@search.example.test/find?q=bread';
    const body = message({ e, from: FROM, ref, at: '1999-01-01', name: 'Maria Meier' });
    expect(await told(await send(app, body, { token }))).toEqual(TAKEN);
    const [row, ...more] = await rows(site, id);
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      site_id: site.siteId,
      version_id: site.versionId,
      page_key: 'home',
      events: ['view', 'seen:hero', 'depth:100'],
      source: { from: FROM, ref: 'search.example.test' },
    });
    for (const never of [ADDRESS, 'Maria', 'secret', 'bread', '1999', site.host, token]) {
      expect(row?.whole).not.toContain(never);
    }
  });

  it('takes the time of the server', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId);
    await send(appOf(), message(), { token });
    expect((await rows(site, id))[0]?.at.toISOString()).toBe(new Date(NOW).toISOString());
  });

  it('keeps no click id without advertising, and no own name as a referrer', async () => {
    const plain = await addVisitor(site.t, site.siteId, { marketing: false });
    const app = appOf();
    await send(app, message({ from: FROM }), { token: plain.token });
    expect((await rows(site, plain.id)).map((r) => r.source)).toEqual([{ from: CUT, ref: null }]);

    const yes = await addVisitor(site.t, site.siteId);
    // The free address while on the own domain, the own domain itself, and another site.
    for (const ref of [site.host, own, sister.host]) {
      const body = message({ from: '/a', ref: `https://${ref}/x` });
      expect((await send(app, body, { token: yes.token, host: own })).status).toBe(204);
    }
    expect((await rows(site, yes.id)).map((r) => r.source)).toEqual([
      { from: '/a', ref: null },
      { from: '/a', ref: null },
      { from: '/a', ref: sister.host },
    ]);
    const alone = message({ ref: `https://${site.host}/x` });
    await send(app, alone, { token: yes.token, host: own });
    expect((await rows(site, yes.id)).at(-1)?.source).toBeNull();
  });
});

describe('what is let go', () => {
  it('leaves no row and the same 204', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId);
    const signal = await addVisitor(site.t, site.siteId);
    const app = appOf();
    const cases: [string, string, Send][] = [
      ['no cookie', message(), {}],
      ['a cookie of no form', message(), { token: 'abc' }],
      ['no known event', message({ e: ['nonsense', 'seen:Maria Meier'] }), { token }],
      ['no event', message({ e: undefined }), { token }],
      ['a signal', message(), { token: signal.token, headers: { 'sec-gpc': '1' } }],
      ['no cookie and no message', 'x=1', {}],
    ];
    for (const [name, body, how] of cases) {
      expect(await told(await send(app, body, how)), name).toEqual(TAKEN);
    }
    expect(await rows(site, id)).toEqual([]);
    expect(await rows(site, signal.id)).toEqual([]);
  });

  it('a write the cap refuses; a visitor who is not asked where the law asks is told to ask', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId, { basis: 'not_asked' });
    const full = () => Promise.reject(new TenantBusyError());
    for (const deps of [{ insert: full }, { standing: full }]) {
      expect(await told(await send(appOf(deps), message(), { token }))).toEqual(TAKEN);
    }
    const asked = await send(appOf(), message(), {
      token,
      headers: { 'x-vercel-ip-country': 'SE' },
    });
    expect(await told(asked)).toEqual({ status: 200, body: '{"do":"ask"}', cookies: [] });
    expect(await rows(site, id)).toEqual([]);
  });

  it("a cookie of another site, and of another company's site of the same id", async () => {
    const mine = await addVisitor(site.t, site.siteId);
    const app = appOf();
    for (const at of [sister, other]) {
      expect(await told(await send(app, message({}, at), { token: mine.token, at }))).toEqual(GONE);
    }
    expect(await rows(site, mine.id)).toEqual([]);
    expect(await rows(other)).toEqual([]);
  });

  it('a cookie whose row is gone ends it and sets the refusal', async () => {
    const app = appOf();
    expect(await told(await send(app, message(), { token: newToken() }))).toEqual(GONE);
  });

  it('a withdrawal between what the reader saw and the write: no row, and the refusal', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId);
    let seen: VisitorStanding | undefined;
    const app = appOf({
      standing: async (request, of) => {
        seen = await standingOf(request, of);
        await dropVisitor(site.t, id);
        return seen;
      },
    });
    expect(await told(await send(app, message(), { token }))).toEqual(GONE);
    expect(seen?.state).toBe('known');
    expect(await rows(site, id)).toEqual([]);
  });

  it('advertising taken back between the two: the cut source', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId, { marketing: false });
    const app = appOf({
      standing: async () => ({
        state: 'known',
        visitor: { id, marketing: true, landingUrl: null },
        basis: 'yes',
      }),
    });
    await send(app, message({ from: FROM }), { token });
    expect((await rows(site, id)).map((r) => r.source)).toEqual([{ from: CUT, ref: null }]);
  });
});

describe('a request that is no message of ours', () => {
  it('is 400, 403 or 413 without a body, and nothing is written', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId);
    const app = appOf();
    const cases: [string, number, string | Uint8Array<ArrayBuffer>, Send][] = [
      ['another type', 400, message(), { headers: { 'content-type': 'text/plain' } }],
      ['compressed', 400, message(), { headers: { 'content-encoding': 'gzip' } }],
      ['another page', 403, message(), { headers: { origin: 'https://evil.example.test' } }],
      ['another of our sites', 403, message(), { headers: { origin: `https://${sister.host}` } }],
      ['no origin and no referer', 403, message(), { headers: { origin: null } }],
      [
        'origin null with a foreign referer',
        403,
        message(),
        { headers: { origin: 'null', referer: 'https://evil.example.test/' } },
      ],
      ['announced too long', 413, message(), { headers: { 'content-length': '8193' } }],
      ['too long', 413, `v=${'a'.repeat(70_000)}`, {}],
      ['a NUL', 400, `${message()}&from=%00`, {}],
      ['half a pair', 400, `${message()}&from=%ED%A0%80`, {}],
      ['wrong bytes', 400, new Uint8Array([0x76, 0x3d, 0xff]), {}],
      ['a version twice', 400, message({ v: [site.versionId, site.versionId] }), {}],
      ['no page', 400, message({ p: undefined }), {}],
    ];
    for (const [name, status, body, how] of cases) {
      expect(await told(await send(app, body, { token, ...how })), name).toEqual(bare(status));
    }
    expect((await send(app, '', { token, method: 'GET' })).status).toBe(404);
    const referer = { origin: null, referer: `https://${site.host}/about` };
    expect(await rows(site, id)).toEqual([]);
    expect((await send(app, message(), { token, headers: referer })).status).toBe(204);
    expect(await rows(site, id)).toHaveLength(1);
  });

  it('a body that does not arrive is given up', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId);
    const app = appOf({ bodyMs: 50 });
    const waiting = new ReadableStream({
      start(stream) {
        stream.enqueue(new TextEncoder().encode('v='));
      },
    });
    expect(await told(await send(app, waiting, { token }))).toEqual(bare(400));
    expect(await rows(site, id)).toEqual([]);
  });
});

describe('the site as it is', () => {
  it('without the feature, not online, and only looked at', async () => {
    const at = await onlineSite(example('consultancy'));
    try {
      const { id, token } = await addVisitor(at.t, at.siteId);
      const how = { token, at };
      expect((await send(appOf(), message({}, at), how)).status).toBe(404);
      await setFeatures(at.t.tenantId, { 'sites.tracking': true });
      await setStatus(at.t, at.siteId, 'paused');
      expect((await send(appOf(), message({}, at), how)).status).toBe(404);
      await setStatus(at.t, at.siteId, 'live');
      await setOverdue(at.t.tenantId, 31);
      await chooseUnpaid(at.t.tenantId, 'keep');
      expect((await send(appOf(), message({}, at), how)).status).toBe(403);
      expect(await rows(at, id)).toEqual([]);
      await setOverdue(at.t.tenantId, 15);
      expect(await told(await send(appOf(), message({}, at), how))).toEqual(TAKEN);
      expect(await rows(at, id)).toHaveLength(1);
    } finally {
      await purgeTenant(at.t.tenantId);
    }
  });

  it('a database that does not answer is 503 without a cookie, never "gone"', async () => {
    const away = () =>
      Promise.reject(
        Object.assign(new Error('away'), { code: 'ECONNREFUSED', syscall: 'connect' }),
      );
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { token } = await addVisitor(site.t, site.siteId);
    for (const deps of [{ standing: away }, { insert: away }]) {
      const answer = await send(appOf(deps), message({ from: FROM }), { token });
      expect(await told(answer)).toEqual(bare(503));
    }
    for (const call of log.mock.calls) {
      expect(call).toEqual(['sites.visit_undone', { siteId: site.siteId, error: 'ECONNREFUSED' }]);
    }
    log.mockRestore();
  });

  it('a write the database ended, as one that waited too long for a lock, is 503 too', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { id, token } = await addVisitor(site.t, site.siteId);
    for (const code of ['55P03', '57014', 'TRANSACTION_TIMEOUT', 'NO_ANSWER']) {
      const ended = () => Promise.reject(Object.assign(new Error('ended'), { code }));
      expect(await told(await send(appOf({ insert: ended }), message(), { token }))).toEqual(
        bare(503),
      );
    }
    expect(await rows(site, id)).toEqual([]);
    log.mockRestore();
  });
});

describe('the limits', () => {
  /** An app whose reader knows the visitor named by the cookie, and which only counts rows. */
  function counting(real: string[] = []) {
    const written: string[] = [];
    const app = appOf({
      standing: async (request) => {
        const id = request.headers.get('cookie')?.split('=')[1] ?? '';
        return {
          state: 'known',
          visitor: { id, marketing: false, landingUrl: null },
          basis: 'yes',
        };
      },
      insert: async (db, made) => {
        const id = made[0]?.visitorId ?? '';
        if (real.includes(id)) return insertBeacon(db, made);
        written.push(id);
        return 1;
      },
    });
    return { app, written };
  }
  /** Sends `n` messages of one visitor from one address; every answer is the same 204. */
  async function many(
    app: App,
    visitor: string,
    ip: string,
    n: number,
    host = site.host,
  ): Promise<void> {
    for (let i = 0; i < n; i += 1) {
      const answer = await send(app, message(), { token: visitor, ip, host });
      expect(answer.status).toBe(204);
    }
  }

  it('the 61st message of a visitor in a minute is let go', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId);
    const app = appOf();
    for (let i = 0; i < 61; i += 1) {
      expect(await told(await send(app, message(), { token }))).toEqual(TAKEN);
    }
    expect(await rows(site, id)).toHaveLength(60);
  });

  it('the 3,001st of a site too, whoever sends it', async () => {
    const { app, written } = counting();
    for (let v = 0; v < 50; v += 1) {
      await many(app, `v${v}`, `198.51.100.${Math.floor(v / 10)}`, 60);
    }
    expect(written).toHaveLength(3_000);
    await many(app, 'late', '198.51.100.200', 1);
    expect(written).toHaveLength(3_000);
  });

  it('an address has 600 a minute by the limit of the route', async () => {
    const { app, written } = counting();
    for (let v = 0; v < 10; v += 1) await many(app, `v${v}`, ADDRESS, 60);
    const answer = await send(app, message(), { token: 'v10' });
    expect(answer.status).toBe(429);
    expect(written).toHaveLength(600);
  });

  it('an address has 600 at a site, by whichever of its names it asks', async () => {
    const { app, written } = counting();
    for (let v = 0; v < 12; v += 1) {
      await many(app, `v${v}`, ADDRESS, 60, v % 2 === 0 ? site.host : own);
    }
    expect(written).toHaveLength(600);
    await many(app, 'elsewhere', '192.0.2.9', 1);
    expect(written).toHaveLength(601);
  });

  it.each<[string, number, (n: number) => string]>([
    ['/56', 750, (n) => `2001:db8:1:${n.toString(16)}::1`],
    ['/48', 1_000, (n) => `2001:db8:1:${(n * 256).toString(16)}::1`],
  ])(
    'a %s with a hundred visitors has %i, and a visitor from elsewhere is written',
    async (_name, most, address) => {
      const { id } = await addVisitor(site.t, site.siteId);
      const { app, written } = counting([id]);
      for (let v = 0; v < 100; v += 1) await many(app, `v${v}`, address(v), 60);
      expect(written).toHaveLength(most);
      const before = (await rows(site, id)).length;
      expect(await told(await send(app, message(), { token: id, ip: '192.0.2.9' }))).toEqual(TAKEN);
      // The reader above knows a visitor by the cookie's value: here that is the id of a row.
      expect((await rows(site, id)).length).toBe(before + 1);
    },
  );
});
