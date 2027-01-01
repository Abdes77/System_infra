// `siteDomains.*` at the API level (TWS1S09, packages/server/src/procedures/site-domains.ts;
// autobuild/SPEC.md Q45.105, Q45.111): the names of the tenant's own for one website. The lifecycle
// is `portalDomains.*`'s with the surface of the site (../sites/domains.test.ts has its rules): here
// are the site each call names, the feature, the grant, the refusals with their codes, and what still
// answers while the websites' hosting project is missing. Workspaces and names of this file only; the
// hosting is the mock, driven by HOSTING_MOCK_VERIFIED.
import { AUDIT_LOG_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mockHostedDomains } from '../../src/adapters/hosting.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import { appDomain, tenantDomain } from '../../src/domain.ts';
import { proofRecord, setMockTxtRecords } from '../../src/domain-proof.ts';
import { resolveSiteHost } from '../../src/sites/index.ts';
import { testApp } from '../../src/testing.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { unique } from '../request-path/support.ts';
import { emptySite, rowsOf } from '../sites/store-support.ts';
import { nameSite, removeSiteNames, setFeatures, setOverdue } from '../sites/support.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
afterEach(() => {
  setMockTxtRecords({});
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(removeSiteNames);

interface DomainOut {
  hostname: string;
  status: 'pending' | 'active';
  verifiedAt: string | null;
  record: { type: string; name: string; value: string } | null;
}
const PATHS = ['list', 'request', 'verify', 'remove'] as const;

const run = unique('sd');
const name = (label: string): string => `${label}.${run}.example.test`;

let a: Workspace;
let b: Workspace;
/** A website of A with its free address, a second one of A, and one of B. */
let site: string;
let sister: string;
let theirs: string;
let app: ReturnType<typeof testApp>;

const at = (ws: Workspace) => ({ tenantId: ws.tenantId, target: 'tenant' as const });

beforeAll(async () => {
  [a, b] = [await crmWorkspace(), await crmWorkspace()];
  for (const ws of [a, b]) {
    await setFeatures(ws.tenantId, { 'sites.core': true, 'sites.domains': true });
  }
  [site, sister, theirs] = [await emptySite(at(a)), await emptySite(at(a)), await emptySite(at(b))];
  await nameSite(a.tenantId, site, name('free'));
  app = testApp();
}, 60_000);

const call = <T>(procedure: string, input?: unknown, ws = a) =>
  answer<T>(app.as(ws.members.admin.session, ws.host).call(`siteDomains.${procedure}`, input));
const request = (hostname: string, siteId = site, ws = a) =>
  call<DomainOut>('request', { siteId, hostname }, ws);
const verify = (hostname: string, siteId = site, ws = a) =>
  call<DomainOut>('verify', { siteId, hostname }, ws);
const remove = (hostname: string, siteId = site, ws = a) =>
  call<{ hostname: string }>('remove', { siteId, hostname }, ws);
const list = async (siteId = site, ws = a) => {
  const got = await call<{ domains: DomainOut[] }>('list', { siteId }, ws);
  expect(got.status).toBe(200);
  return got.data.domains;
};
const inputOf = (path: (typeof PATHS)[number], siteId: string) =>
  path === 'list' ? { siteId } : { siteId, hostname: name('any') };
const refusal = (data: unknown) => {
  const { code, data: more } = data as {
    code?: string;
    data?: { reason?: string; issues?: unknown };
  };
  return [code, more?.reason ?? more?.issues];
};

describe('who may use siteDomains.*', () => {
  it('a workspace without sites.domains adds and verifies nothing; an admin lists and removes its names', async () => {
    const plain = await crmWorkspace();
    await setFeatures(plain.tenantId, { 'sites.core': true, 'sites.domains': true });
    const siteId = await emptySite(at(plain));
    const [active, pending] = [name('active'), name('pending')];
    vi.stubEnv('HOSTING_MOCK_VERIFIED', active);
    for (const n of [active, pending]) {
      expect((await request(n, siteId, plain)).status, n).toBe(200);
    }
    expect((await verify(active, siteId, plain)).data).toMatchObject({ status: 'active' });
    const other = name('other');
    expect((await request(other, theirs, b)).status).toBe(200);

    // Also with no feature of the websites at all. An app keeps the features for 30 s.
    for (const [features, left] of [
      [{ 'sites.domains': false }, [active, pending]],
      [{ 'sites.core': false }, [pending]],
    ] as const) {
      await setFeatures(plain.tenantId, features);
      app = testApp();
      expect((await list(siteId, plain)).map((d) => d.hostname).sort()).toEqual([...left].sort());
      expect((await request(name('no'), siteId, plain)).status).toBe(404);
      for (const n of left) expect((await verify(n, siteId, plain)).status, n).toBe(404);

      // Without the grant neither; nor a name or a site of another company.
      for (const role of ['viewer', 'sales'] as const) {
        const as = app.as(plain.members[role].session, plain.host);
        for (const [path, input] of [
          ['list', { siteId }],
          ['remove', { siteId, hostname: left[0] }],
        ] as const) {
          const got = await as.call(`siteDomains.${path}`, input);
          expect([path, role, got.status]).toEqual([path, role, 403]);
        }
      }
      expect((await remove(other, siteId, plain)).status).toBe(404);
      expect((await remove(other, theirs, plain)).status).toBe(404);
      expect((await call('list', { siteId: theirs }, plain)).status).toBe(404);
      expect(await list(theirs, b)).toMatchObject([{ hostname: other, status: 'pending' }]);
      expect((await remove(left[0], siteId, plain)).data).toEqual({ hostname: left[0] });
    }
    expect(await resolveSiteHost(active)).toBeNull();
    for (const n of [active, pending]) expect(mockHostedDomains('site')).not.toContain(n);
    expect(await list(siteId, plain)).toEqual([]);
    // Given back: another company can have it, with the proof that it is theirs now.
    const proof = proofRecord(b.tenantId, active);
    const refused = await request(active, theirs, b);
    expect(refused.status).toBe(409);
    expect(refused.data).toMatchObject({ data: { reason: 'hostname_proof', record: proof } });
    setMockTxtRecords({ [proof.name]: [proof.value] });
    expect((await request(active, theirs, b)).status).toBe(200);
    for (const n of [active, other]) expect((await remove(n, theirs, b)).status, n).toBe(200);
  }, 60_000);

  it('without it the stage of the bill, the preview of a role and an API key are as before', async () => {
    const plain = await crmWorkspace();
    await setFeatures(plain.tenantId, { 'sites.core': true, 'sites.domains': true });
    const siteId = await emptySite(at(plain));
    const n = name('bill');
    expect((await request(n, siteId, plain)).status).toBe(200);
    await setFeatures(plain.tenantId, {
      'sites.domains': false,
      'api.keys': true,
      builder: true,
      'builder.role_preview': true,
    });
    app = testApp();

    // A procedure asks for the caller's own published grant (`withAccess`): to name the admin's role
    // gives a viewer nothing, and an admin who looks as a viewer still has the admin's.
    const previewed = async (
      role: 'admin' | 'viewer',
      as: string,
      path: 'list' | 'remove',
      input: unknown,
    ) => {
      const request = new Request(`https://${plain.host}/api/rpc/siteDomains/${path}`, {
        method: 'POST',
        headers: {
          origin: `https://${plain.host}`,
          cookie: plain.members[role].session.cookie,
          'content-type': 'application/json',
          [PREVIEW_HEADER]: PREVIEW_VALUES.live,
          [PREVIEW_ROLES_HEADER]: as,
        },
        body: JSON.stringify({ json: input }),
      });
      return (await app.fetch(request)).status;
    };
    expect(await previewed('viewer', ROLE_IDS.admin, 'list', { siteId })).toBe(403);
    expect(await previewed('viewer', ROLE_IDS.admin, 'remove', { siteId, hostname: n })).toBe(403);
    expect(await previewed('admin', ROLE_IDS.viewer, 'list', { siteId })).toBe(200);
    const { key } = await keyFor(plain, ROLE_IDS.admin);
    expect((await v1(app, plain.host, key, 'publicApi/self')).status).toBe(200);
    for (const [path, input] of [
      ['list', { siteId }],
      ['remove', { siteId, hostname: n }],
    ] as const) {
      const got = await v1(app, plain.host, key, `siteDomains/${path}`, input);
      expect([path, got.status]).toEqual([path, 404]);
    }

    for (const [days, listed, removed] of [
      [15, undefined, 'TENANT_READ_ONLY'],
      [31, 'TENANT_LOCKED', 'TENANT_LOCKED'],
    ] as const) {
      await setOverdue(plain.tenantId, days);
      app = testApp();
      const looked = await call<{ code?: string }>('list', { siteId }, plain);
      expect([days, looked.data.code]).toEqual([days, listed]);
      expect([days, refusal((await remove(n, siteId, plain)).data)[0]]).toEqual([days, removed]);
    }
    await setOverdue(plain.tenantId, null);
    app = testApp();
    expect(await list(siteId, plain)).toMatchObject([{ hostname: n, status: 'pending' }]);
    expect((await remove(n, siteId, plain)).status).toBe(200);
  }, 60_000);

  it('needs the grant customize, and a session; an id is a UUID in lower case', async () => {
    for (const path of PATHS) {
      for (const role of ['viewer', 'sales'] as const) {
        const as = app.as(a.members[role].session, a.host);
        const got = await as.call(`siteDomains.${path}`, inputOf(path, site));
        expect([path, role, got.status]).toEqual([path, role, 403]);
      }
      const nobody = await app.as(null, a.host).call(`siteDomains.${path}`, inputOf(path, site));
      expect([path, nobody.status]).toEqual([path, 401]);
      for (const bad of [site.toUpperCase(), 'x']) {
        expect([path, bad, (await call(path, inputOf(path, bad))).status]).toEqual([
          path,
          bad,
          400,
        ]);
      }
    }
  });
});

describe('a name of a website', () => {
  it('request, verify, remove: the record, active once it is there, and gone', async () => {
    const n = name('www');
    const requested = await request(` ${n.toUpperCase()}. `);
    expect(requested.status).toBe(200);
    expect(requested.data).toMatchObject({
      hostname: n,
      status: 'pending',
      verifiedAt: null,
      record: { type: 'CNAME', name: n },
    });
    // The free address is none of the names.
    expect(await list()).toEqual([requested.data]);
    expect(mockHostedDomains('site')).toContain(n);
    expect(mockHostedDomains('client')).not.toContain(n);
    expect((await verify(n)).data).toMatchObject({ status: 'pending' });
    expect(await resolveSiteHost(n)).toBeNull();

    vi.stubEnv('HOSTING_MOCK_VERIFIED', n);
    const done = await verify(n);
    expect(done.data).toMatchObject({ hostname: n, status: 'active', record: null });
    expect(await resolveSiteHost(n)).toMatchObject({
      site: { tenantId: a.tenantId, siteId: site },
    });

    expect((await remove(n)).data).toEqual({ hostname: n });
    expect(await resolveSiteHost(n)).toBeNull();
    expect(mockHostedDomains('site')).not.toContain(n);
    expect(await list()).toEqual([]);
    expect([(await remove(n)).status, (await verify(n)).status]).toEqual([404, 404]);
    const audit = await rowsOf<{ action: string }>(
      at(a),
      `select action from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and object_id = $2 order by id`,
      [a.tenantId, n],
    );
    expect(audit.map((row) => row.action)).toEqual([
      'site.domain.request',
      'site.domain.activate',
      'site.domain.remove',
    ]);
  });

  it('refuses a bad name, one of the platform, one taken and a fourth', async () => {
    for (const [hostname, code] of [
      ['not a host', 'invalid'],
      [`x.${appDomain()}`, 'reserved'],
      [`x.${tenantDomain()}`, 'reserved'],
    ] as const) {
      const got = await request(hostname);
      expect([hostname, got.status, ...refusal(got.data)]).toEqual([
        hostname,
        422,
        'VALIDATION',
        [{ path: 'hostname', code }],
      ]);
    }
    const names = [1, 2, 3].map((i) => name(`own${i}`));
    for (const n of names) expect((await request(n)).status, n).toBe(200);
    // Another site of the same company and another company cannot have it either.
    for (const [siteId, ws] of [
      [sister, a],
      [theirs, b],
    ] as const) {
      const again = await request(names[0] as string, siteId, ws);
      expect([again.status, ...refusal(again.data)]).toEqual([409, 'CONFLICT', 'hostname_taken']);
    }
    const fourth = await request(name('own4'));
    expect([fourth.status, ...refusal(fourth.data)]).toEqual([
      422,
      'VALIDATION',
      [{ path: 'hostname', code: 'too_many' }],
    ]);
    for (const n of names) expect((await remove(n)).status, n).toBe(200);
  });
});

describe('the site is asked about first', () => {
  it("one that is not there and another company's: NOT_FOUND, whatever the name", async () => {
    const n = name('b');
    expect((await request(n, theirs, b)).status).toBe(200);
    const before = await list(theirs, b);
    for (const siteId of [newId(), theirs]) {
      for (const path of PATHS) {
        const input = path === 'list' ? { siteId } : { siteId, hostname: n };
        const got = await call(path, input);
        expect([path, got.status, refusal(got.data)[0]]).toEqual([path, 404, 'NOT_FOUND']);
      }
      // Nothing was asked of the hosting for it.
      const own = name('nowhere');
      expect((await request(own, siteId)).status).toBe(404);
      expect(mockHostedDomains('site')).not.toContain(own);
    }
    expect(await list(theirs, b)).toEqual(before);
    expect((await remove(n, theirs, b)).status).toBe(200);
  });

  it('a name of another site of the company, and the free address, are none of this one', async () => {
    const n = name('sister');
    expect((await request(n, sister)).status).toBe(200);
    vi.stubEnv('HOSTING_MOCK_VERIFIED', n);
    expect(await list()).toEqual([]);
    for (const hostname of [n, name('free')]) {
      expect([hostname, (await verify(hostname)).status]).toEqual([hostname, 404]);
      expect([hostname, (await remove(hostname)).status]).toEqual([hostname, 404]);
    }
    expect(await list(sister)).toMatchObject([{ hostname: n, status: 'pending' }]);
    expect(await resolveSiteHost(name('free'))).toMatchObject({ site: { siteId: site } });
    expect((await remove(n, sister)).status).toBe(200);
  });
});

describe('while the hosting project of the websites is missing', () => {
  it('request and verify say NOT_FOUND before anything is asked; list and remove answer', async () => {
    const n = name('left');
    expect((await request(n)).status).toBe(200);
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    // A token of the hosting without the id of this project.
    vi.stubEnv('HOSTING_API_TOKEN', 'test-token');
    vi.stubEnv('HOSTING_SITE_PROJECT_ID', '');
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (input: URL | string | Request) => {
      asked.push(String(input instanceof Request ? input.url : input));
      return new Response('{}', { status: 500 });
    });
    const fresh = name('fresh');
    expect((await request(fresh)).status).toBe(404);
    expect((await verify(n)).status).toBe(404);
    expect(await list()).toMatchObject([{ hostname: n, status: 'pending' }]);
    expect((await remove(n)).data).toEqual({ hostname: n });
    expect(await list()).toEqual([]);
    expect(asked).toEqual([]);
    // The site is asked about first here too.
    for (const path of PATHS) {
      expect([path, (await call(path, inputOf(path, theirs))).status]).toEqual([path, 404]);
    }
    expect(said).toHaveBeenCalled();
  });
});
