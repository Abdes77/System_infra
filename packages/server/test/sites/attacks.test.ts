// The websites, attacked from outside and from a workspace (step TWS1S12; docs/design/part-45.md
// section 13; autobuild/SPEC.md "Independent review"). One `describe` for each question of the step;
// each case tries something a stranger, a member, a job or staff could try, and asserts the safe
// result. Names on two surfaces and the triggers behind the yes are attacked in
// packages/db/test/sites-attacks.test.ts. Messages no `Request` can hold are sent over a socket to
// the process's own entry (`siteEntry`) behind the adapter apps/site uses. Made-up tenants of this
// file only; the look at suspicious websites is the stand-in, the object store a folder.
import type { Server } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { ROLE_CACHE_TTL_MS } from '@erp/permissions';
import { createRoleCache } from '@erp/permissions/server';
import { siteCss } from '@erp/site';
import { createAdaptorServer, getRequestListener, RequestError } from '@hono/node-server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { newPortalToken } from '../../src/portal/session.ts';
import { contentHash, pictureAddress, styleAddress } from '../../src/sites/addresses.ts';
import { createSiteApp } from '../../src/sites/app.ts';
import { foreignSecrets, SITE_SECRETS, siteEntry, unreadable } from '../../src/sites/health.ts';
import { YES_HOLDS } from '../../src/sites/holds.ts';
import { dropSiteHost, isOwnSite, SITE_HOST_TTL_MS } from '../../src/sites/host.ts';
import { YES_HOLDS_IN_MAX } from '../../src/sites/pages.ts';
import { PREVIEW_PATH } from '../../src/sites/preview.ts';
import { PREVIEW_LIMIT } from '../../src/sites/preview-pages.ts';
import { BASE_SITE_ROUTES, STYLE_LIMIT, siteRoutes } from '../../src/sites/routes.ts';
import { createSiteGate } from '../../src/sites/serve.ts';
import { passEveryLook } from '../../src/sites/stand-in.ts';
import {
  approveVersion,
  goBack,
  pauseSite,
  resumeSite,
  riskCheckSet,
  setRiskCheck,
} from '../../src/sites/store.ts';
import { isActiveSiteAddress } from '../../src/tenant-payments/seams.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { useLocalStore } from '../files/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import {
  addPicture,
  ask,
  example,
  freeName,
  headersOf,
  linkTo,
  madeAssets,
  type Online,
  onlineSite,
  ownName,
  putVersion,
  SITES,
  stillClock,
  withPicture,
} from './serve-support.ts';
import {
  docOf,
  emptySite,
  person,
  rowsOf,
  save,
  staff,
  system,
  tracesOf,
} from './store-support.ts';
import {
  chooseUnpaid,
  decisionStatement,
  nameSite,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
  setTenantStatus,
  siteStatement,
  tenantSql,
  versionStatement,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** Two companies whose websites look alike but for the name that stands on every page. */
let a: Online & { own: string };
let b: Online & { own: string };
const MARK = { a: 'Alpha Consulting', b: 'Beta Consulting' } as const;
const tenants: TestTenant[] = [];
const keep = <T extends Online>(made: T): T => {
  tenants.push(made.t);
  return made;
};

beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  useLocalStore();
  passEveryLook();
  const side = async (name: string) => {
    const made = keep(await onlineSite({ ...example('consultancy'), name }));
    const own = await nameSite(made.t.tenantId, made.siteId, ownName(), 'custom', 'pending');
    return { ...made, own };
  };
  [a, b] = [await side(MARK.a), await side(MARK.b)];
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await removeSiteNames();
  await removeUnpaidChoices();
  for (const { tenantId } of tenants) await purgeTenant(tenantId);
});

/** A page of theirs, with the name of the company in its title. */
const PAGE = '/approach';
/** An app of its own with the routes every site has, on a clock only the test moves. */
function newApp(reported: unknown[] = []) {
  const { clock, now } = stillClock();
  const reportError = (error: unknown) => void reported.push(error);
  const routes = siteRoutes({ assets: () => madeAssets(), now, reportError });
  return { clock, app: createSiteApp({ routes, assets: madeAssets(), now, reportError }) };
}
const statusOf = async (app: ReturnType<typeof newApp>['app'], url: string) =>
  (await ask(app, url)).status;

describe('question 1: from the host to the tenant', () => {
  let server: Server;
  let port = 0;
  beforeAll(async () => {
    const entry = siteEntry(newApp().app, { role: async () => {}, ping: async () => {} });
    server = createAdaptorServer({ fetch: entry }) as Server;
    server.removeAllListeners('request');
    // As apps/site/server/index.ts has it.
    server.on(
      'request',
      getRequestListener(entry, {
        errorHandler: (error) => unreadable(error instanceof RequestError ? 400 : 500),
      }),
    );
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });
  /** What comes back for a message written by hand, its bytes as they stand. */
  const send = (path: string, lines: readonly string[]): Promise<string> =>
    new Promise((done, fail) => {
      const head = [`GET ${path} HTTP/1.1`, ...lines, 'Connection: close'];
      const socket = connect(port, '127.0.0.1', () => {
        socket.write(Buffer.from(`${head.join('\r\n')}\r\n\r\n`, 'utf8'));
      });
      let text = '';
      socket.on('data', (part) => {
        text += part;
      });
      socket.on('end', () => done(text));
      socket.on('error', fail);
    });

  it('a host in any writing is the site it names exactly, or no site', async () => {
    const label = a.host.split('.')[0] ?? '';
    const same = [a.host, a.host.toUpperCase(), `${a.host}:443`, `${a.host}:8080`, `${a.host}.`];
    for (const host of same) {
      const text = await send(PAGE, [`Host: ${host}`]);
      expect(text, host).toMatch(/^HTTP\/1\.1 200 /);
      expect(text, host).toContain(MARK.a);
      expect(text, host).not.toContain(MARK.b);
    }
    const odd = [
      `${b.host}@${a.host}`,
      `${a.host}@${b.host}`,
      `x:y@${a.host}`,
      `${a.host}:80@${b.host}`,
      `${a.host}:443:443`,
      `${a.host}:x`,
      `${a.host}, ${b.host}`,
      `${a.host} ${b.host}`,
      `${a.host}\t${b.host}`,
      `${a.host}/${b.host}`,
      `${a.host}\\${b.host}`,
      `${a.host}?${b.host}`,
      `${a.host}#${b.host}`,
      `${a.host}%00.${b.host}`,
      `${a.host}%2e`,
      `${a.host}..`,
      `.${a.host}`,
      `www.${a.host}`,
      `${b.host}.${a.host}`,
      a.host.replace(label, `%${label.charCodeAt(0).toString(16)}${label.slice(1)}`),
      a.host.replace(label, `ｓ${label.slice(1)}`),
      a.host.replaceAll('.', '。'),
      `${label}\u00ad.${SITES}`,
      `xn--${label}.${SITES}`,
      label,
      SITES,
      '127.0.0.1',
      '[::1]',
      'localhost',
      a.own,
    ];
    for (const host of odd) {
      const text = await send(PAGE, [`Host: ${host}`]);
      expect(text, JSON.stringify(host)).toMatch(/^HTTP\/1\.1 (400|404) /);
      expect(text, JSON.stringify(host)).not.toMatch(/Consulting/);
    }
  });

  it('no other header and no query names another site', async () => {
    const others = [
      `X-Forwarded-Host: ${b.host}`,
      `X-Forwarded-Server: ${b.host}`,
      `X-Original-Host: ${b.host}`,
      `X-Host: ${b.host}`,
      `Forwarded: host=${b.host};proto=https`,
      `X-Original-URL: https://${b.host}/`,
      `X-Rewrite-URL: https://${b.host}/`,
      `X-Vercel-Deployment-Url: ${b.host}`,
      `X-Tenant: ${b.t.subdomain}`,
      `Origin: https://${b.host}`,
      `Referer: https://${b.host}/`,
    ];
    const query = `?__tenant=${b.t.subdomain}&host=${b.host}&site=${b.siteId}`;
    const text = await send(`${PAGE}${query}`, [`Host: ${a.host}`, ...others]);
    expect(text).toMatch(/^HTTP\/1\.1 200 /);
    expect(text).toContain(MARK.a);
    for (const word of [MARK.b, b.host, b.siteId, b.versionId, b.t.tenantId]) {
      expect(text).not.toContain(word);
    }
    for (const lines of [
      [`Host: ${a.host}`, `Host: ${b.host}`],
      [`Host: nobody.${SITES}`, ...others],
    ]) {
      expect(await send(PAGE, lines)).not.toMatch(/ 200 |Consulting/);
    }
    // Asked for by a whole address, which names a second host.
    expect(await send(`http://${b.host}${PAGE}`, [`Host: ${a.host}`])).not.toMatch(/Consulting/);
  });

  it('a name let go and taken by another company shows that one, and no private link of before', async () => {
    const { app, clock } = newApp();
    const api = platformApi();
    const name = await nameSite(a.t.tenantId, a.siteId, ownName(), 'custom');
    const token = await linkTo(a.t, a.versionId);
    const link = `https://${name}${PREVIEW_PATH}${token}`;
    expect(await (await ask(app, `https://${name}${PAGE}`)).text()).toContain(MARK.a);
    expect(await statusOf(app, link)).toBe(200);
    await api.site_domain_deactivate(a.t.tenantId, name);
    await nameSite(b.t.tenantId, b.siteId, name, 'custom');
    clock.now += SITE_HOST_TTL_MS;
    const page = await (await ask(app, `https://${name}${PAGE}`)).text();
    expect(page).toContain(MARK.b);
    expect(page).not.toContain(MARK.a);
    expect(await statusOf(app, link)).toBe(404);
    await api.site_domain_deactivate(b.t.tenantId, name);
  });
});

describe('question 2: a name that is somebody else’s workspace or portal', () => {
  it('is never a website here, and a website is no workspace', async () => {
    const { app } = newApp();
    const portal = ownName();
    await platformApi().portal_domain_request(b.t.tenantId, portal);
    for (const host of [a.t.host, b.t.host, portal]) {
      expect(await statusOf(app, `https://${host}${PAGE}`), host).toBe(404);
    }
    const members = testApp();
    for (const host of [a.host, b.host]) {
      const answer = await members.fetch(new Request(`https://${host}/api/auth/get-session`));
      expect(answer.status, host).toBe(404);
    }
    await platformApi().portal_domain_deactivate(b.t.tenantId, portal);
  });
});

describe('question 3: a pointer planted past the triggers', () => {
  it('shows nothing: the server asks for the yes itself', async () => {
    const site = await onlineSite(docOf('before'), { t: a.t });
    const other = await putVersion(a.t, site.siteId, docOf('planted'), {
      number: 2,
      yes: false,
      live: false,
    });
    // As the one role the triggers let through: a yes for another content than the version has.
    const planted = newId();
    await tenantSql(a.t, 'migrator', [
      decisionStatement(a.t.tenantId, site.siteId, other.versionId, planted),
      [
        'update tenant.sites set live_approval_id = $3::uuid where tenant_id = $1::uuid and id = $2::uuid',
        [a.t.tenantId, site.siteId, planted],
      ],
    ]);
    const { app } = newApp();
    for (const path of ['/', PAGE, '/robots.txt', '/sitemap.xml']) {
      expect(await statusOf(app, `https://${site.host}${path}`), path).toBe(404);
    }
  });
});

describe('question 4: who puts something online', () => {
  let ws: Workspace;
  let app: ReturnType<typeof testApp>;
  const target = () => ({ tenantId: ws.tenantId, target: 'tenant' as const });
  beforeAll(async () => {
    ws = await crmWorkspace();
    await setFeatures(ws.tenantId, { 'sites.core': true, 'sites.edit': true });
    app = testApp();
  }, 120_000);

  const call = async (session: Pick<TestSession, 'cookie'>, path: string, input: unknown) => {
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/rpc/${path.replaceAll('.', '/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          cookie: session.cookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    const { json } = (await res.json()) as { json: { code?: string } };
    return { status: res.status, code: json.code };
  };
  /** A site with two versions agreed to, the second online, and a third nobody agreed to. */
  async function prepared() {
    const siteId = await emptySite(target());
    const db = getTenantDb(ws.tenantId);
    const made = [];
    for (const n of [1, 2, 3]) made.push(await save(target(), siteId, `${n}`));
    let rev = 1;
    for (const { versionId, sha256 } of made.slice(0, 2)) {
      const yes = { siteId, versionId, sha256, purpose: 'go_live', expectedRev: rev } as const;
      ({ rev } = await approveVersion(db, person(), yes));
    }
    const { versionId, sha256 } = made[2] as (typeof made)[number];
    return { db, siteId, rev, next: { siteId, versionId, sha256, purpose: 'go_live' as const } };
  }

  it('a job, a role, a key and staff: no yes, no way back and no resume, in the store itself', async () => {
    const { db, siteId, rev, next } = await prepared();
    const refused = { code: 'site_not_a_person' };
    const before = await tracesOf(target(), siteId);
    for (const actor of [system(), staff(), { ...person(), staffId: newId() }]) {
      await expect(approveVersion(db, actor, { ...next, expectedRev: rev })).rejects.toMatchObject(
        refused,
      );
      await expect(goBack(db, actor, { siteId, expectedRev: rev })).rejects.toMatchObject(refused);
    }
    expect(await tracesOf(target(), siteId)).toEqual(before);
    // Ending something is everybody's who may: a job takes the site off, and only a person puts it on.
    await pauseSite(db, system(), { siteId });
    const paused = await tracesOf(target(), siteId);
    for (const actor of [system(), staff()]) {
      await expect(resumeSite(db, actor, { siteId })).rejects.toMatchObject(refused);
    }
    expect(await tracesOf(target(), siteId)).toEqual(paused);
    expect((await resumeSite(db, person(), { siteId })).status).toBe('live');
  });

  it('somebody removed, or whose right was taken, a moment ago', async () => {
    const { siteId, rev, next } = await prepared();
    const { admin } = ws.members;
    const { mover } = ws;
    // Every process keeps who has which role for `ROLE_CACHE_TTL_MS` at most (permissions.md R11).
    const clock = { now: Date.now() };
    app = testApp({ roles: createRoleCache({ now: () => clock.now }) });
    const give = (roleIds: string[]) =>
      call(admin.session, 'members.setRoles', { userId: mover.userId, roleIds });
    const calls: [string, Record<string, unknown>][] = [
      ['sites.approve', { ...next, expectedRev: rev }],
      ['sites.back', { siteId, expectedRev: rev }],
      ['sites.resume', { siteId }],
      ['sites.previewLink', { siteId, versionId: next.versionId }],
    ];
    expect((await give([ROLE_IDS.admin])).status).toBe(200);
    // The right is there: a yes for a test.
    const test = { ...next, purpose: 'test', expectedRev: rev };
    expect((await call(mover.session, 'sites.approve', test)).status).toBe(200);
    const before = await tracesOf(target(), siteId);
    expect((await give([ROLE_IDS.viewer])).status).toBe(200);
    clock.now += ROLE_CACHE_TTL_MS;
    for (const [path, input] of calls) {
      expect(await call(mover.session, path, input), path).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect((await give([ROLE_IDS.admin])).status).toBe(200);
    clock.now += ROLE_CACHE_TTL_MS;
    expect((await call(mover.session, 'sites.get', { siteId })).status).toBe(200);
    // Who is removed is none at once, whatever roles are still kept.
    const removed = await call(admin.session, 'members.remove', { userId: mover.userId });
    expect(removed.status).toBe(200);
    for (const [path, input] of calls) {
      expect([401, 403], path).toContain((await call(mover.session, path, input)).status);
    }
    expect(await tracesOf(target(), siteId)).toEqual(before);
  });

  it('the same person as a member of another company only', async () => {
    const { siteId, rev, next } = await prepared();
    // One address is one user everywhere; what counts is where that user is a member.
    const email = `${unique('both')}@example.test`;
    const other = await seedTenant({ subdomain: unique('oth'), plan: 'standard', users: [email] });
    const session = await signInAs(email, other.host);
    const before = await tracesOf(target(), siteId);
    for (const [path, input] of [
      ['sites.approve', { ...next, expectedRev: rev }],
      ['sites.back', { siteId, expectedRev: rev }],
      ['sites.get', { siteId }],
    ] as const) {
      expect([401, 403], path).toContain((await call(session, path, input)).status);
    }
    expect(await tracesOf(target(), siteId)).toEqual(before);
  });

  it('two tabs with the same old revision, at once: one change', async () => {
    const { siteId, rev, next } = await prepared();
    const { session } = ws.members.admin;
    const ended = await Promise.all([
      call(session, 'sites.approve', { ...next, expectedRev: rev }),
      call(session, 'sites.back', { siteId, expectedRev: rev }),
    ]);
    expect(ended.map(({ status }) => status).sort()).toEqual([200, 409]);
    for (const path of ['sites.back', 'sites.approve']) {
      const late = await call(session, path, { ...next, expectedRev: rev });
      expect(late, path).toMatchObject({ status: 409 });
    }
  });
});

describe('question 5: the private link', () => {
  const linkAt = (host: string, token: string, path = '') =>
    `https://${host}${PREVIEW_PATH}${token}${path}`;

  it('one letter more, less or other, and the link of another company, open nothing', async () => {
    const { app } = newApp();
    const token = await linkTo(a.t, a.versionId);
    expect(await statusOf(app, linkAt(a.host, token))).toBe(200);
    const turned = token.startsWith('A') ? 'B' : 'A';
    const others = [
      newPortalToken(),
      `${turned}${token.slice(1)}`,
      token.slice(0, -1),
      `${token}A`,
      `${token}%00`,
      `${token}=`,
      token.toLowerCase() === token ? token.toUpperCase() : token.toLowerCase(),
      `%20${token}`,
      `' or '1'='1`,
      '',
    ];
    for (const other of others) expect(await statusOf(app, linkAt(a.host, other)), other).toBe(404);
    for (const host of [b.host, `nobody.${SITES}`, a.own]) {
      expect(await statusOf(app, linkAt(host, token)), host).toBe(404);
    }
  });

  it('guessing links, and made-up names of a style, end at a limit for one address', async () => {
    const limits = [
      [PREVIEW_LIMIT, () => `${PREVIEW_PATH}${newPortalToken()}`, 404],
      [STYLE_LIMIT, () => styleAddress(a.versionId, contentHash(newId())), 200],
    ] as const;
    for (const [limit, path, usual] of limits) {
      const { app, clock } = newApp();
      const from = (address: string, host = a.host) =>
        ask(app, `https://${host}${path()}`, { headers: { 'x-forwarded-for': address } });
      const statuses: number[] = [];
      for (let n = 0; n < limit.max; n += 50) {
        const some = Array.from({ length: 50 }, () => from('192.0.2.7'));
        statuses.push(...(await Promise.all(some)).map(({ status }) => status));
      }
      expect(new Set(statuses)).toEqual(new Set([usual]));
      const refused = await from('192.0.2.7');
      expect([refused.status, refused.headers.has('vercel-cdn-cache-control')]).toEqual([
        429,
        false,
      ]);
      // Another visitor, and the next minute.
      expect((await from('192.0.2.8')).status).toBe(usual);
      clock.now += limit.windowSeconds * 1_000;
      expect((await from('192.0.2.7')).status).toBe(usual);
      // A whole page with all its files, several times over, stays below it.
      expect(limit.max).toBeGreaterThanOrEqual(600);
    }
  }, 30_000);

  it('of a version flagged since is shut; its token stands in no audit row and no event', async () => {
    const site = await onlineSite(docOf('shown'), { t: a.t });
    const draft = await putVersion(a.t, site.siteId, docOf('draft'), { number: 2, yes: false });
    const token = await linkTo(a.t, draft.versionId);
    const { app } = newApp();
    expect(await statusOf(app, linkAt(site.host, token))).toBe(200);
    await tenantSql(a.t, 'client', [
      [
        `insert into tenant.site_flags (tenant_id, id, site_id, version_id, codes, source)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, array['fake_bank'], 'nightly')`,
        [a.t.tenantId, newId(), site.siteId, draft.versionId],
      ],
    ]);
    expect(await statusOf(app, linkAt(site.host, token))).toBe(404);
    const written = [
      await rowsOf(a.t, `select to_jsonb(x) as row from ${AUDIT_LOG_SOURCE} x`),
      await rowsOf(a.t, `select to_jsonb(x) as row from ${OUTBOX_SOURCE} x`),
      await rowsOf(a.t, 'select to_jsonb(x) as row from tenant.site_previews x'),
    ];
    for (const rows of written) expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(written)).not.toContain(token);
  });

  it('after a restore of the company shows the version it showed, and no other (TWS1-F2)', async () => {
    const site = await onlineSite(docOf('online'), { t: a.t });
    const draft = await putVersion(a.t, site.siteId, docOf('private draft'), {
      number: 2,
      yes: false,
    });
    const token = await linkTo(a.t, draft.versionId);
    const shown = async () => {
      const answer = await ask(newApp().app, linkAt(site.host, token));
      return [answer.status, await answer.text()];
    };
    const before = await shown();
    expect(before).toEqual([200, expect.stringContaining('private draft')]);
    // The two calls a restore makes of the database, for a table that is rewound.
    await withConn('admin', a.t.target, async (c) => {
      const run = newId();
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.t.tenantId]);
      await c.query(
        `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, 'user_groups', 0,
           (select array_agg(t.attname::text order by t.attnum) from pg_attribute t
             where t.attrelid = 'tenant.user_groups'::regclass and t.attnum > 0
               and not t.attisdropped), '[]'::jsonb)`,
        [a.t.tenantId, run],
      );
      await c.query(
        `select tenant_fn.restore_swap($1::uuid, $2::uuid, array['user_groups'], '{}'::jsonb)`,
        [a.t.tenantId, run],
      );
      await c.query('commit');
    });
    expect(await shown()).toEqual(before);
  });
});

describe('question 6: what is kept, and for whom', () => {
  it('nothing a visitor sends changes what the network keeps for the next one', async () => {
    const plain = await ask(newApp().app, `https://${a.host}${PAGE}`);
    const expected = [plain.status, headersOf(plain), await plain.text()];
    expect(headersOf(plain)).toMatchObject({ 'vercel-cdn-cache-control': expect.any(String) });
    const { app } = newApp();
    const visits: RequestInit[] = [
      {
        headers: { cookie: 'session=1; lang=de; __prerender_bypass=x', authorization: 'Bearer x' },
      },
      { headers: { 'accept-language': 'de', accept: 'application/json' } },
      { headers: { 'x-forwarded-proto': 'http', 'x-forwarded-host': b.host } },
      { headers: { range: 'bytes=0-9', 'accept-encoding': 'br' } },
      { headers: { 'x-http-method-override': 'DELETE', 'if-none-match': '"other"' } },
      { headers: { purpose: 'prefetch', 'user-agent': '<script>alert(1)</script>' } },
    ];
    for (const query of ['', '?q=%3Cscript%3E', '?lang=de&mode=pages&version=x']) {
      for (const visit of visits) {
        const answer = await ask(app, `https://${a.host}${PAGE}${query}`, visit);
        expect([answer.status, headersOf(answer), await answer.text()]).toEqual(expected);
      }
    }
    const head = await ask(app, `https://${a.host}${PAGE}`, { method: 'HEAD' });
    expect([head.status, headersOf(head), await head.text()]).toEqual([200, expected[1], '']);
  });

  it('a 404 of a name nobody had is not what its first website shows', async () => {
    const { app } = newApp();
    const host = freeName();
    expect(await statusOf(app, `https://${host}${PAGE}`)).toBe(404);
    const siteId = newId();
    await tenantSql(a.t, 'client', [siteStatement(a.t.tenantId, siteId)]);
    await putVersion(a.t, siteId, { ...example('consultancy'), name: 'Gamma Consulting' });
    await nameSite(a.t.tenantId, siteId, host);
    // As the activation of a name does; another process knows it after NO_SITE_TTL_MS.
    dropSiteHost(host);
    expect(await (await ask(app, `https://${host}${PAGE}`)).text()).toContain('Gamma Consulting');
  });

  it('a picture: only by the yes of this site, and only at the address a page names', async () => {
    const siteId = newId();
    const [shown, draft] = [newId(), newId()];
    const site = await onlineSite(withPicture(shown), { t: a.t, siteId });
    for (const id of [shown, draft]) await addPicture(a.t, siteId, 'shop', [480, 960], id);
    const second = await putVersion(a.t, siteId, withPicture(draft), { number: 2, yes: false });
    const { app } = newApp();
    const at = (path: string, host = site.host) => statusOf(app, `https://${host}${path}`);
    const good = pictureAddress(shown, 480);
    expect(await at(good)).toBe(200);
    const bad = [
      pictureAddress(draft, 480),
      pictureAddress(newId(), 480),
      `${good}?x`,
      `${good}/`,
      `/${good}`,
      good.replace('/480.', '/481.'),
      good.replace('/480.', '/0480.'),
      good.replace('/480.', '/%3480.'),
      good.replace('.webp', '.WEBP'),
      good.replace(shown, shown.toUpperCase()),
    ];
    for (const path of bad) expect(await at(path), path).toBe(404);
    expect(await at(good, b.host)).toBe(404);
    expect(
      await at(styleAddress(second.versionId, contentHash(siteCss(withPicture(draft).design)))),
    ).toBe(404);
  });
});

describe('question 7: what a company that does not pay can still do', () => {
  it('the choice of staff keeps pages online, and no closed company, whatever it says', async () => {
    const site = keep(await onlineSite(docOf('unpaid')));
    const { tenantId } = site.t;
    const now = async (path = '/') => statusOf(newApp().app, `https://${site.host}${path}`);
    await setOverdue(tenantId, 31);
    expect(await now()).toBe(404);
    await chooseUnpaid(tenantId, 'keep');
    expect(await now()).toBe(200);
    // What takes something is shut, and no payer is sent back to a site nobody can answer for.
    expect(await isActiveSiteAddress(tenantId, site.host)).toBe(false);
    await setTenantStatus(tenantId, 'closed');
    for (const path of ['/', PAGE, '/robots.txt', '/_s/ticket']) {
      expect(await now(path), path).toBe(404);
    }
    await setTenantStatus(tenantId, 'active');
    await chooseUnpaid(tenantId, undefined);
    expect(await now()).toBe(404);
    await setOverdue(tenantId, null);
    expect(await now()).toBe(200);
  });
});

describe('question 8: what a stranger reaches', () => {
  it('only `GET`, only these addresses, and none of the product’s own', async () => {
    expect(BASE_SITE_ROUTES.map(({ method, path }) => `${method} ${path}`).sort()).toEqual([
      'GET /_s/i/:id/:file',
      'GET /_s/preview/:token/*',
      'GET /_s/script/:file',
      'GET /_s/style/:file',
      'GET /_s/style/fonts/:file',
      'GET /_s/ticket',
    ]);
    const { app } = newApp();
    const paths = [
      '/api/rpc/sites/list',
      '/api/auth/get-session',
      '/api/internal/cron',
      '/_s/',
      '/_s/../api/rpc',
      '/_s/preview',
      '/.env',
      '/index.func/index.mjs',
      '/__proto__',
      '/constructor',
    ];
    for (const path of paths) {
      for (const method of ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH', 'PROPFIND']) {
        const answer = await ask(app, `https://${a.host}${path}`, { method });
        expect([answer.status, await answer.text()], `${method} ${path}`).toEqual([404, '404']);
      }
    }
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) {
      expect((await ask(app, `https://${a.host}/`, { method })).status, method).toBe(404);
    }
  });

  it('the process may hold five secrets, and names every other kind it is given', () => {
    expect([...SITE_SECRETS].sort()).toEqual([
      'DATABASE_SECRET_KEYS',
      'FILES_S3_ACCESS_KEY_ID',
      'FILES_S3_SECRET_ACCESS_KEY',
      'SITES_SIGNING_KEY',
      'VISITOR_TOKEN_KEY',
    ]);
    const given = ['AUTH_SECRET', 'DATABASE_URL', 'PGPASSWORD', 'STRIPE_SECRET_KEY'];
    expect(foreignSecrets(Object.fromEntries(given.map((name) => [name, 'x'])))).toEqual(given);
  });

  it('an address that only looks like one of ours is none', async () => {
    const asTheBrowserHasIt = (host: string) => new URL(`https://${host}/`).hostname;
    for (const host of [a.host, a.host.toUpperCase(), `${a.host}:8443`, `user@${a.host}`, SITES]) {
      expect(await isOwnSite(asTheBrowserHasIt(host)), host).toBe(true);
    }
    for (const host of [
      `${a.host}.evil.example.test`,
      `${a.host}@evil.example.test`,
      `evil${SITES}`,
      `evil-${SITES}`,
      a.host.replace('.', '-'),
      a.own,
      a.t.host,
      'localhost',
      '127.0.0.1',
    ]) {
      expect(await isOwnSite(asTheBrowserHasIt(host)), host).toBe(false);
      expect(await isActiveSiteAddress(a.t.tenantId, asTheBrowserHasIt(host)), host).toBe(false);
    }
  });

  it('a payment’s question: the caller’s transaction, nothing kept, no other company’s site', async () => {
    const site = await onlineSite(docOf('pay'), { t: a.t });
    const gate = createSiteGate({ now: stillClock().now });
    const live = (host: string, t: TestTenant) =>
      getTenantDb(t.tenantId).read((tx) => gate.live(host, tx));
    expect((await live(site.host, a.t)).answer).toBe('open');
    expect(await live(site.host, b.t)).toEqual({ answer: 'unknown' });
    expect(await live(b.host, a.t)).toEqual({ answer: 'unknown' });
    expect(await isActiveSiteAddress(b.t.tenantId, site.host)).toBe(false);
    // On the same clock: had the first answer been kept, the pause would not be seen.
    await pauseSite(getTenantDb(a.t.tenantId), person(), { siteId: site.siteId });
    expect(await live(site.host, a.t)).toEqual({ answer: 'off', why: 'paused' });
  });

  it('a yes that holds, in both writings, for 40 made-up histories', async () => {
    let seed = 20_261_231;
    const pick = (n: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % n;
    };
    const siteId = newId();
    const versions: string[] = [];
    const statements = [siteStatement(a.t.tenantId, siteId)];
    for (let n = 1; n <= 40; n += 1) {
      const versionId = newId();
      versions.push(versionId);
      statements.push(versionStatement(a.t.tenantId, siteId, versionId, n));
      for (let i = pick(7); i >= 0; i -= 1) {
        // Few moments, so that some fall on the same one.
        const over = { ago: `${pick(4)} hours`, ...(pick(5) === 0 && { sha256: 'b'.repeat(64) }) };
        const decision = (['yes', 'yes', 'withdrawn', 'feedback'] as const)[pick(4)] ?? 'yes';
        statements.push(
          decisionStatement(a.t.tenantId, siteId, versionId, newId(), decision, over),
        );
      }
    }
    await tenantSql(a.t, 'migrator', statements);
    const by = (condition: string) =>
      rowsOf<{ id: string }>(
        a.t,
        `select a.id::text as id from tenant.site_versions v
           join tenant.site_approvals a
             on a.tenant_id = v.tenant_id and a.site_id = v.site_id and a.version_id = v.id
          where v.tenant_id = $1::uuid and v.site_id = $2::uuid and ${condition} order by 1`,
        [a.t.tenantId, siteId],
      );
    const one = await by(YES_HOLDS);
    expect(one.length).toBeGreaterThan(5);
    expect(await by(YES_HOLDS_IN_MAX)).toEqual(one);
  });
});

describe('question 9: what a stranger writes', () => {
  it('stands in no log line, no report, no audit row and no event', async () => {
    const mark = `anna.andersson.${newId().slice(-12)}`;
    const said: unknown[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...line) => void said.push(line));
    }
    const reported: Error[] = [];
    const [siteId, picture] = [newId(), newId()];
    const site = await onlineSite(withPicture(picture), { t: a.t, siteId });
    await addPicture(a.t, siteId, 'shop', [480], picture);
    const { app } = newApp(reported);
    const headers = {
      cookie: `name=${mark}`,
      'user-agent': mark,
      referer: `https://${mark}.example.test/?mail=${mark}`,
      'x-forwarded-for': mark,
      'accept-language': mark,
      'if-none-match': `"${mark}"`,
      authorization: `Bearer ${mark}`,
    };
    const paths = [
      `/${mark}`,
      `${PAGE}?mail=${mark}@example.test&utm_source=${mark}`,
      `/_s/style/${mark}.css`,
      `/_s/i/${mark}/480.webp`,
      `/_s/script/${mark}.js`,
      `${PREVIEW_PATH}${mark}?${mark}`,
      `/_s/ticket?for=${mark}&version=${mark}&page=${mark}&section=${mark}`,
      `/robots.txt?${mark}`,
      `/sitemap.xml?${mark}`,
    ];
    const visit = async () => {
      for (const path of paths) {
        await ask(app, `https://${site.host}${path}`, { headers });
        const body = `mail=${mark}`;
        await ask(app, `https://${site.host}${path}`, { method: 'POST', headers, body });
        await ask(app, `https://${mark}.example.test${path}`, { headers });
      }
    };
    await visit();
    // And an error of ours, which is reported: in production there is no object store here.
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('NODE_ENV', 'production');
    const url = `https://${site.host}${pictureAddress(picture, 480)}`;
    const answer = await ask(app, url, { headers });
    useLocalStore();
    expect([answer.status, await answer.text()]).toEqual([500, '500']);
    expect(reported).toHaveLength(1);
    const told = reported.flatMap((error) =>
      Object.getOwnPropertyNames(error).map((key) => Reflect.get(error, key)),
    );
    const written = [
      await rowsOf(a.t, `select to_jsonb(x) as row from ${AUDIT_LOG_SOURCE} x`),
      await rowsOf(a.t, `select to_jsonb(x) as row from ${OUTBOX_SOURCE} x`),
    ];
    expect(JSON.stringify([said, told, written])).not.toContain(mark);
  });
});

describe('question 10: the stand-in of the look', () => {
  it('is taken where the environment says by name that it is no hosted one, and nowhere else', () => {
    setRiskCheck(null);
    try {
      for (const [app, hosted] of [
        ['', ''],
        [' ', ''],
        ['prod', ''],
        ['produciton', ''],
        ['production', ''],
        ['staging', ''],
        ['preview', ''],
        ['test', 'preview'],
        ['development', 'preview'],
        ['development', 'production'],
        ['test', 'staging'],
      ] as const) {
        vi.stubEnv('APP_ENV', app);
        vi.stubEnv('VERCEL_ENV', hosted);
        expect(() => passEveryLook(), `${app}/${hosted}`).toThrow();
        expect(riskCheckSet(), `${app}/${hosted}`).toBe(false);
      }
      for (const [app, hosted] of [
        ['test', ''],
        ['development', ''],
        [' Development ', 'development'],
      ] as const) {
        vi.stubEnv('APP_ENV', app);
        vi.stubEnv('VERCEL_ENV', hosted);
        passEveryLook();
        expect(riskCheckSet(), `${app}/${hosted}`).toBe(true);
        setRiskCheck(null);
      }
    } finally {
      vi.stubEnv('APP_ENV', 'test');
      vi.stubEnv('VERCEL_ENV', '');
      passEveryLook();
    }
  });
});
