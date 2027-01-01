// T12ES06a: the single sign-on connections of a workspace (docs/design/part-12.md 2.16, 4.3, 4.4):
// `signin.ssoList`, `signin.ssoSave`, `signin.ssoRemove`, the store of `src/sso/connections.ts`, the
// issuer's discovery through the gate for outgoing calls (`src/sso/fetch.ts`) and the outbox
// handler of `sso.connection.disabled`. One HTTPS stand-in named `idp.test`, reached through
// `createTestEgress`; one `testApp`, three workspaces: `a` and `b` hold `signin.sso`, `n` does not.
import { readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type Egress, EgressError } from '@erp/egress';
import { createTestEgress } from '@erp/egress/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import * as client from 'openid-client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { activeConnections, getConnection } from '../../src/sso/connections.ts';
import { ssoFetch } from '../../src/sso/fetch.ts';
import { openClientSecret } from '../../src/sso/secrets.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const pem = (name: string) =>
  readFileSync(new URL(`../../../egress/src/testing/${name}.pem`, import.meta.url), 'utf8');
/** Two certificates of the repository's test fixtures. */
const CERT = samlTestCredentials().certificate;
const CERT_2 = pem('cert');

const IDP = 'https://idp.test';
const ISSUER = `${IDP}/oidc/acme`;
const CLIENT_ID = 'client-1';
const SECRET = 'a-client-secret-nobody-may-see';

const app = testApp();
let mock: Awaited<ReturnType<typeof startIdpMock>>;
let gate: Egress;
/** Every request the gate was asked for. */
let asked: { url: string; hosts: readonly string[] }[] = [];
/** The codes of the calls the gate refused. */
let refusedByGate: string[] = [];
let a: Workspace;
let b: Workspace;
let n: Workspace;

interface Listed {
  id: string;
  protocol: string;
  name: string;
  status: string;
  oidc: {
    issuer: string;
    clientId: string;
    hasClientSecret: boolean;
    companyOnly: boolean;
    issuerKind: string;
  } | null;
  saml: { entityId: string; ssoUrl: string; certificates: string[] } | null;
  claimMap: Record<string, string>;
  jit: boolean;
  defaultRoleIds: string[];
  version: number;
  callbackUrls: string[];
  metadataUrls: string[];
}
interface List {
  connections: Listed[];
  domains: {
    domain: string;
    record: { type: string; name: string; value: string };
    verifiedAt: string | null;
    lastCheckedAt: string | null;
  }[];
  hosts: string[];
  scimBaseUrls: string[];
}
type ErrorBody = {
  code?: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
};
type Input = Record<string, unknown>;

const call = <T>(w: Workspace, path: string, input?: unknown, session = w.members.admin.session) =>
  answer<T>(app.as(session, w.host).call(path, input));
const list = async (w: Workspace) => (await call<List>(w, 'signin.ssoList')).data;
const save = (w: Workspace, input: Input) => call<Listed>(w, 'signin.ssoSave', input);
const remove = (w: Workspace, id: string) => call<{ id: string }>(w, 'signin.ssoRemove', { id });
const issues = (r: { data: unknown }) =>
  ((r.data as ErrorBody).data?.issues ?? []).map((i) => `${i.path}:${i.code}`);

const oidc = (over: Input = {}, inner: Input = {}): Input => ({
  protocol: 'oidc',
  name: 'Acme ID',
  status: 'draft',
  oidc: { issuer: ISSUER, clientId: CLIENT_ID, clientSecret: SECRET, ...inner },
  ...over,
});
const saml = (over: Input = {}, inner: Input = {}): Input => ({
  protocol: 'saml',
  name: 'Acme SAML',
  status: 'draft',
  saml: { entityId: 'urn:acme', ssoUrl: `${IDP}/saml/sso`, certificates: [CERT], ...inner },
  ...over,
});
/** Saves and expects success. */
async function saved(w: Workspace, input: Input): Promise<Listed> {
  const r = await save(w, input);
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data;
}
/** The change of `c` that sets `over`; what is left out stays. */
const change = (w: Workspace, c: Listed, over: Input) =>
  saved(w, {
    id: c.id,
    version: c.version,
    protocol: c.protocol,
    name: c.name,
    status: c.status,
    ...over,
  });

const sql = <T extends Record<string, unknown> = Record<string, unknown>>(
  w: Workspace,
  text: string,
  params: unknown[] = [],
) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const rows = await c.query(text, params);
    await c.query('commit');
    return rows as unknown as T[];
  });
const platformSql = <T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => withConn('migrator', 'platform', async (c) => (await c.query(text, params)) as unknown as T[]);

const rowsOf = (w: Workspace) =>
  sql(w, 'select * from tenant.sso_connections where tenant_id = $1::uuid order by id', [
    w.tenantId,
  ]);
/** The topics of the events about a connection, oldest first; `sso.connection.` left out. */
const topics = async (w: Workspace, id: string) =>
  (
    await sql<{ topic: string; payload: { connectionId: string } }>(
      w,
      `select topic, payload from tenant.outbox
        where topic like 'sso.connection.%' and payload->>'connectionId' = $1
        order by created_at, id`,
      [id],
    )
  ).map((r) => {
    expect(r.payload).toEqual({ connectionId: id });
    return r.topic.replace('sso.connection.', '');
  });
/** The topics written by `run`, sorted (events of one change share their time). */
async function topicsOf(w: Workspace, id: string, run: () => Promise<unknown>) {
  const before = await topics(w, id);
  await run();
  const after = await topics(w, id);
  for (const t of before) after.splice(after.indexOf(t), 1);
  return after.sort();
}
const auditOf = (w: Workspace, id: string) =>
  sql<{ action: string; detail: Record<string, unknown> }>(
    w,
    'select action, detail from tenant.audit_log where object_id = $1 order by at, id',
    [id],
  );

/** Links the viewer to the connection and leaves a pending link code. */
async function link(w: Workspace, connectionId: string) {
  await sql(
    w,
    `insert into tenant.sso_identities (tenant_id, connection_id, subject, user_id, email)
     values ($1::uuid, $2::uuid, $3, $4::uuid, 'viewer@example.test')`,
    [w.tenantId, connectionId, 'subject-1', w.members.viewer.userId],
  );
  await sql(
    w,
    `insert into tenant.sso_link_codes
       (tenant_id, id, connection_id, subject, user_id, code_hash, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, 'subject-2', $4::uuid, 'hash', now() + interval '1 hour')`,
    [w.tenantId, newId(), connectionId, w.members.sales.userId],
  );
}
const links = async (w: Workspace, connectionId: string) => {
  const [row] = await sql<{ i: number; c: number }>(
    w,
    `select (select count(*)::int from tenant.sso_identities
              where tenant_id = $1::uuid and connection_id = $2::uuid) as i,
            (select count(*)::int from tenant.sso_link_codes
              where tenant_id = $1::uuid and connection_id = $2::uuid) as c`,
    [w.tenantId, connectionId],
  );
  return [row?.i, row?.c];
};

/** Extra hosts the gate resolves: to private addresses, or to nothing reachable. */
const PRIVATE: Record<string, string[]> = {
  'metadata.test': ['169.254.169.254'],
  'intranet.test': ['10.0.0.7'],
  'mixed.test': ['93.184.216.34', '127.0.0.1'],
};

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  mock = await startIdpMock({
    port: 0,
    tls: { cert: pem('cert'), key: pem('key') },
    publicBase: IDP,
  });
  const real = createTestEgress({
    resolve: { 'idp.test': ['93.184.216.34'], 'other.test': ['93.184.216.35'], ...PRIVATE },
    // Every name leads to the stand-in, so only the gate's checks keep a private one out.
    connect: Object.fromEntries(
      ['idp.test', 'other.test', ...Object.keys(PRIVATE)].map((h) => [h, mock.connectTarget]),
    ),
  });
  gate = {
    check: (url, policy) => real.check(url, policy),
    request: (req, policy) => {
      asked.push({ url: req.url, hosts: policy.hosts });
      return real.request(req, policy).catch((error: unknown) => {
        refusedByGate.push(error instanceof EgressError ? error.code : String(error));
        throw error;
      });
    },
  };
  setEgressForTests(gate);
  for (const issuer of ['acme', 'next']) {
    const res = await real.request(
      {
        method: 'POST',
        url: `${IDP}/control/oidc-client`,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          issuer,
          clientId: CLIENT_ID,
          clientSecret: SECRET,
          redirectUris: ['https://acme.example.test/api/sso/oidc/callback'],
        }),
      },
      { hosts: ['idp.test'] },
    );
    expect(res.status).toBe(200);
  }
  const [sso, none] = await Promise.all([seedPlan(['core', 'signin.sso']), seedPlan(['core'])]);
  [a, b, n] = await Promise.all([crmWorkspace(sso), crmWorkspace(sso), crmWorkspace(none)]);
}, 180_000);

afterEach(() => {
  asked = [];
  refusedByGate = [];
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  await mock.close();
  await closeJobsHarness();
  resetJobs();
}, 30_000);

describe('saving and listing', () => {
  it('stores an OIDC connection as given and lists it with the addresses of every active host', async () => {
    const domain = `${unique('sso')}.example.com`;
    const pending = `${unique('sso')}.example.com`;
    await platformSql(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
       values ($1, $3::uuid, 'custom', 'active', now()), ($2, $3::uuid, 'custom', 'pending', null)`,
      [domain, pending, a.tenantId],
    );
    const added = await call<{ record: unknown }>(a, 'signin.domainAdd', {
      domain: 'people.example.com',
    });
    const c = await saved(
      a,
      oidc({
        name: '  Acme ID ',
        claimMap: { email: 'upn', groups: ' roles ' },
        jit: false,
        defaultRoleIds: [ROLE_IDS.viewer, ROLE_IDS.sales, ROLE_IDS.viewer],
      }),
    );
    const hosts = [a.host, domain];
    expect(c).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      protocol: 'oidc',
      name: 'Acme ID',
      status: 'draft',
      oidc: {
        issuer: ISSUER,
        clientId: CLIENT_ID,
        hasClientSecret: true,
        companyOnly: false,
        issuerKind: 'unknown',
      },
      saml: null,
      claimMap: { email: 'upn', groups: 'roles' },
      jit: false,
      defaultRoleIds: [ROLE_IDS.viewer, ROLE_IDS.sales].sort(),
      version: 1,
      // One address per connection (the mix-up attack, ../../src/sso/oidc.ts).
      callbackUrls: hosts.map((h) => `https://${h}/api/sso/oidc/callback/${c.id}`),
      metadataUrls: [],
    });
    const s = await saved(a, saml());
    expect(s).toMatchObject({
      saml: { entityId: 'urn:acme', ssoUrl: `${IDP}/saml/sso` },
      oidc: null,
      claimMap: {},
      jit: true,
      defaultRoleIds: [],
      callbackUrls: hosts.map((h) => `https://${h}/api/sso/saml/acs`),
      metadataUrls: hosts.map((h) => `https://${h}/api/sso/saml/metadata/${s.id}`),
    });
    expect(await list(a)).toEqual({
      editable: true,
      connections: [c, s],
      domains: [
        {
          domain: 'people.example.com',
          record: added.data.record,
          verifiedAt: null,
          lastCheckedAt: null,
        },
      ],
      hosts,
      scimBaseUrls: hosts.map((h) => `https://${h}/api/scim/v2`),
    });
    // A draft asks nobody.
    expect(asked).toEqual([]);
    await platformSql('delete from platform.tenant_domains where hostname = any($1::text[])', [
      [domain, pending],
    ]);
    await remove(a, c.id);
    await remove(a, s.id);
  });

  it('a change keeps what is left out, raises the version, and refuses a stale one', async () => {
    const c = await saved(a, oidc({ claimMap: { name: 'cn' }, defaultRoleIds: [ROLE_IDS.viewer] }));
    const renamed = await change(a, c, { name: 'Renamed' });
    expect(renamed).toEqual({ ...c, name: 'Renamed', version: 2 });
    const stale = await save(a, { ...oidc(), id: c.id, version: 1 });
    expect(stale.status).toBe(409);
    expect((stale.data as unknown as ErrorBody).code).toBe('CONFLICT');
    expect(issues(await save(a, { ...oidc(), id: c.id }))).toEqual(['version:version_required']);
    const [first, second] = await Promise.all([
      save(a, { ...oidc({ name: 'One' }), id: c.id, version: 2 }),
      save(a, { ...oidc({ name: 'Two' }), id: c.id, version: 2 }),
    ]);
    expect([first?.status, second?.status].sort()).toEqual([200, 409]);
    expect((await getConnection(a.db, c.id))?.version).toBe(3);
    await remove(a, c.id);
  });

  it('getConnection and activeConnections read the tenant only, an id that is none as null', async () => {
    const draft = await saved(a, oidc());
    const active = await saved(a, saml({ status: 'active' }));
    expect((await activeConnections(a.db)).map((c) => c.id)).toEqual([active.id]);
    expect((await getConnection(a.db, draft.id))?.oidc?.issuer).toBe(ISSUER);
    expect(await getConnection(b.db, draft.id)).toBeNull();
    expect(await getConnection(a.db, 'no id')).toBeNull();
    expect(await activeConnections(b.db)).toEqual([]);
    await remove(a, draft.id);
    await remove(a, active.id);
  });
});

describe('the checks', () => {
  const refusals: [string, Input, string[]][] = [
    ['an empty name', oidc({ name: '  ' }), ['name:name']],
    ['a name of 101 characters', oidc({ name: 'x'.repeat(101) }), ['name:name']],
    ['a name with a control character', oidc({ name: 'a\u0000b' }), ['name:name']],
    ['a name with half a character', oidc({ name: 'a\ud800b' }), ['name:name']],
    [
      'an http issuer',
      oidc({}, { issuer: 'http://idp.test/oidc/acme' }),
      ['oidc.issuer:oidc_issuer_https'],
    ],
    [
      'an issuer that is no address',
      oidc({}, { issuer: 'idp.test' }),
      ['oidc.issuer:oidc_issuer_https'],
    ],
    [
      'an issuer with user info',
      oidc({}, { issuer: 'https://u:p@idp.test' }),
      ['oidc.issuer:oidc_issuer_https'],
    ],
    [
      'an issuer with a query',
      oidc({}, { issuer: `${ISSUER}?x=1` }),
      ['oidc.issuer:oidc_issuer_https'],
    ],
    [
      'an issuer with a pattern for a host',
      oidc({}, { issuer: 'https://*.test' }),
      ['oidc.issuer:oidc_issuer_https'],
    ],
    ['no client id', oidc({}, { clientId: ' ' }), ['oidc.clientId:oidc_client_id']],
    [
      'no client secret',
      oidc({}, { clientSecret: undefined }),
      ['oidc.clientSecret:oidc_client_secret'],
    ],
    [
      'an empty client secret',
      oidc({}, { clientSecret: '' }),
      ['oidc.clientSecret:oidc_client_secret'],
    ],
    [
      'an OIDC connection without its part',
      { protocol: 'oidc', name: 'x', status: 'draft' },
      [
        'oidc.issuer:oidc_issuer_https',
        'oidc.clientId:oidc_client_id',
        'oidc.clientSecret:oidc_client_secret',
      ],
    ],
    [
      'an http sign-on address',
      saml({}, { ssoUrl: 'http://idp.test/saml' }),
      ['saml.ssoUrl:saml_sso_url_https'],
    ],
    ['no entity id', saml({}, { entityId: '' }), ['saml.entityId:saml_entity_id']],
    [
      'no certificate',
      saml({}, { certificates: [] }),
      ['saml.certificates:saml_certificate_invalid'],
    ],
    [
      'one certificate that does not parse',
      saml({}, { certificates: [CERT, 'not a certificate'] }),
      ['saml.certificates:saml_certificate_invalid'],
    ],
    [
      'two certificates in one entry',
      saml({}, { certificates: [`${CERT}\n${CERT_2}`] }),
      ['saml.certificates:saml_certificate_invalid'],
    ],
    ['an unknown claim key', oidc({ claimMap: { phone: 'tel' } }), ['claimMap:claim_map_key']],
    ['an empty claim value', oidc({ claimMap: { email: ' ' } }), ['claimMap:claim_map_key']],
    [
      'a claim value with half a character',
      oidc({ claimMap: { email: 'a\udc00' } }),
      ['claimMap:claim_map_key'],
    ],
    [
      'a role the tenant does not have',
      oidc({ defaultRoleIds: [newId()] }),
      ['roleIds:unknown_role'],
    ],
  ];
  it.each(refusals)('refuses %s and stores nothing', async (_name, input, codes) => {
    const before = await rowsOf(a);
    const r = await save(a, input);
    expect(r.status).toBe(422);
    expect(issues(r)).toEqual(codes);
    expect(await rowsOf(a)).toEqual(before);
    expect(asked).toEqual([]);
  });

  it('refuses another protocol on a change', async () => {
    const c = await saved(a, oidc());
    const r = await save(a, { ...saml(), id: c.id, version: c.version });
    expect(issues(r)).toEqual(['protocol:protocol_fixed']);
    await remove(a, c.id);
  });

  it('gives the answer of members.setRoles for default roles, also for stored ones when activated', async () => {
    const gone = newId();
    const mine = await save(a, oidc({ defaultRoleIds: [gone] }));
    const theirs = await call(a, 'members.setRoles', {
      userId: a.mover.userId,
      roleIds: [gone],
    });
    expect(mine.status).toBe(theirs.status);
    expect(issues(mine)).toEqual(issues(theirs));

    // A role that went away since: the connection can be switched off, not on.
    const c = await saved(a, saml({ status: 'active' }));
    await sql(
      a,
      `update tenant.sso_connections set default_role_ids = array[$3]::uuid[]
        where tenant_id = $1::uuid and id = $2::uuid`,
      [a.tenantId, c.id, gone],
    );
    const off = await change(a, c, { status: 'disabled' });
    expect(off.defaultRoleIds).toEqual([gone]);
    const on = await save(a, {
      id: c.id,
      version: off.version,
      protocol: 'saml',
      name: c.name,
      status: 'active',
    });
    expect(issues(on)).toEqual(['roleIds:unknown_role']);
    await remove(a, c.id);
  });
});

describe('the statement companyOnly', () => {
  const stated = (over: Input = {}) => oidc({}, { companyOnly: true, ...over });
  /** The same connection with other parts of its `oidc`; the client secret stays. */
  const again = (over: Input = {}): Input => ({
    oidc: { issuer: ISSUER, clientId: CLIENT_ID, ...over },
  });
  const said = (c: Listed) => c.oidc?.companyOnly;

  it('is stored, listed and in the audit row, and stays until it is taken back', async () => {
    const c = await saved(a, stated());
    expect(c.oidc).toMatchObject({ companyOnly: true, issuerKind: 'unknown' });
    expect((await list(a)).connections).toEqual([c]);
    expect((await getConnection(a.db, c.id))?.oidc?.companyOnly).toBe(true);
    // Left out, with and without the other settings of the part.
    const renamed = await change(a, c, { name: 'Renamed' });
    expect(said(renamed)).toBe(true);
    const same = await change(a, renamed, again());
    expect(said(same)).toBe(true);
    expect(said(await change(a, same, again({ companyOnly: false })))).toBe(false);
    const audit = await auditOf(a, c.id);
    const of = (side: 'old' | 'new') =>
      audit.map((r) => (r.detail[side] as { oidc: Input } | null)?.oidc.companyOnly);
    expect(of('new')).toEqual([true, true, true, false]);
    expect(of('old')).toEqual([undefined, true, true, true]);
    await remove(a, c.id);
  });

  it('is refused for a shared issuer: oidc_issuer_shared, nothing stored', async () => {
    const before = await rowsOf(a);
    for (const issuer of [
      'https://accounts.google.com',
      'https://login.microsoftonline.com/consumers/v2.0',
      'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0',
      'https://appleid.apple.com',
      'https://gitlab.com',
    ]) {
      expect(issues(await save(a, stated({ issuer }))), issuer).toEqual([
        'oidc.companyOnly:oidc_issuer_shared',
      ]);
    }
    expect(await rowsOf(a)).toEqual(before);
    const google = await saved(a, oidc({}, { issuer: 'https://accounts.google.com' }));
    expect(google.oidc).toMatchObject({ companyOnly: false, issuerKind: 'google' });
    await remove(a, google.id);
  });

  it('does not follow a change of the issuer or the client id, unless it is said again', async () => {
    for (const moved of [{ issuer: `${IDP}/oidc/next` }, { clientId: 'client-2' }]) {
      const c = await saved(a, stated());
      expect(said(c)).toBe(true);
      const next = await change(a, c, again(moved));
      expect(said(next)).toBe(false);
      // Back to the first one: what was said of it is gone.
      const back = await change(a, next, again());
      expect(said(back)).toBe(false);
      expect(said(await change(a, back, again({ ...moved, companyOnly: true })))).toBe(true);
      await remove(a, c.id);
    }
  });

  it('setting it and taking it back unlinks nobody and ends no session', async () => {
    let c = await saved(a, oidc({ status: 'active' }));
    await link(a, c.id);
    for (const companyOnly of [true, false]) {
      const written = await topicsOf(a, c.id, async () => {
        c = await change(a, c, again({ companyOnly }));
      });
      expect(said(c)).toBe(companyOnly);
      expect(written).toEqual(['save']);
      expect(await links(a, c.id)).toEqual([1, 1]);
    }
    await remove(a, c.id);
  });

  it('needs the grant manageMembers and a fresh sign-in', async () => {
    const c = await saved(a, oidc());
    const input = { ...stated(), id: c.id, version: c.version };
    const asViewer = await call(a, 'signin.ssoSave', input, a.members.viewer.session);
    expect(asViewer.status).toBe(403);
    const old = await signInAs(a.members.admin.email, a.host);
    const token = decodeURIComponent(/session_token=([^;]+)/.exec(old.cookie)?.[1] ?? '');
    await platformSql(
      `update auth.session set authenticated_at = now() - interval '2 hours',
                               created_at = now() - interval '2 hours' where token = $1`,
      [token.split('.')[0]],
    );
    const stale = await call<ErrorBody>(a, 'signin.ssoSave', input, old);
    expect(stale.data).toMatchObject({ code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } });
    expect((await getConnection(a.db, c.id))?.version).toBe(1);
    await remove(a, c.id);
  });

  it('issuerKind says own for a host of a verified domain', async () => {
    const domain = `${unique('own')}.test`;
    const c = await saved(a, oidc({}, { issuer: `https://id.${domain}` }));
    expect(c.oidc?.issuerKind).toBe('unknown');
    await sql(
      a,
      `insert into tenant.sso_domains (tenant_id, domain, token, verified_at)
       values ($1::uuid, $2, 'token', now())`,
      [a.tenantId, domain],
    );
    expect((await list(a)).connections[0]?.oidc?.issuerKind).toBe('own');
    expect((await change(a, c, { name: 'Renamed' })).oidc?.issuerKind).toBe('own');
    await sql(a, 'delete from tenant.sso_domains where tenant_id = $1::uuid and domain = $2', [
      a.tenantId,
      domain,
    ]);
    await remove(a, c.id);
  });
});

describe('the client secret', () => {
  it('is sealed for the tenant and the connection, and is in no answer, audit row, event or log line', async () => {
    const lines: unknown[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args)),
    );
    const c = await saved(a, oidc({ status: 'active' }));
    const other = 'another-secret-nobody-may-see';
    const rotated = await change(a, c, {
      oidc: { issuer: ISSUER, clientId: CLIENT_ID, clientSecret: other },
    });
    const listed = await list(a);
    const refused = await save(a, {
      ...oidc({ name: '' }, { clientSecret: other }),
      id: c.id,
      version: rotated.version,
    });
    expect(refused.status).toBe(422);
    for (const spy of spies) spy.mockRestore();

    const stored = await getConnection(a.db, c.id);
    const box = stored?.oidc?.clientSecret;
    if (!box) throw new Error('no box stored');
    expect(openClientSecret(a.tenantId, c.id, box)).toBe(other);
    expect(() => openClientSecret(b.tenantId, c.id, box)).toThrow();

    const outbox = await sql(a, `select payload from tenant.outbox where topic like 'sso.%'`);
    const seen = JSON.stringify([
      c,
      rotated,
      listed,
      refused,
      await auditOf(a, c.id),
      outbox,
      lines,
    ]);
    for (const hidden of [SECRET, other, box.data, box.tag]) expect(seen).not.toContain(hidden);
    expect((await auditOf(a, c.id)).map((r) => [r.action, r.detail.clientSecretSet])).toEqual([
      ['sso.connection.save', true],
      ['sso.connection.save', true],
    ]);
    await remove(a, c.id);
  });

  it('without usable keys nothing is stored and nobody is asked: secret_key_missing', async () => {
    const before = await rowsOf(a);
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    const r = await save(a, oidc({ status: 'active' }));
    expect(r.status).toBe(422);
    expect(issues(r)).toEqual(['oidc.clientSecret:secret_key_missing']);
    expect(await rowsOf(a)).toEqual(before);
    expect(asked).toEqual([]);
    // SAML has no secret to seal.
    const s = await saved(a, saml());
    await remove(a, s.id);
  });

  it('stays with the connection on a change without one, but never follows the issuer to another host', async () => {
    const c = await saved(a, oidc());
    const boxOf = async () => (await getConnection(a.db, c.id))?.oidc?.clientSecret;
    const box = await boxOf();
    const next = await change(a, c, { oidc: { issuer: `${IDP}/oidc/next`, clientId: 'client-2' } });
    expect(await boxOf()).toEqual(box);
    const moved = { issuer: 'https://other.test/oidc/acme', clientId: CLIENT_ID };
    const input = { ...oidc(), id: c.id, version: next.version };
    const r = await save(a, { ...input, oidc: moved });
    expect(issues(r)).toEqual(['oidc.clientSecret:oidc_client_secret']);
    await saved(a, { ...input, oidc: { ...moved, clientSecret: 'new-one' } });
    expect(await boxOf()).not.toEqual(box);
    await remove(a, c.id);
  });
});

describe('discovery, through the gate', () => {
  it('asks the issuer once when saved active, on its own host only', async () => {
    const c = await saved(a, oidc({ status: 'active' }));
    expect(c.status).toBe('active');
    expect(asked).toEqual([
      { url: `${ISSUER}/.well-known/openid-configuration`, hosts: ['idp.test'] },
    ]);
    await remove(a, c.id);
  });

  it.each([
    ['an issuer nobody registered', `${IDP}/oidc/unknown`, []],
    ['a name that does not resolve', 'https://nowhere.test', ['dns_failed']],
    ['another port', 'https://idp.test:8443/oidc/acme', ['port']],
    ['a literal address', 'https://127.0.0.1/oidc/acme', ['ip_literal']],
    ['a link-local address', 'https://metadata.test/oidc/acme', ['address_not_public']],
    ['a private address', 'https://intranet.test/oidc/acme', ['address_not_public']],
    ['a name with one private address', 'https://mixed.test/oidc/acme', ['address_not_public']],
    ['an issuer whose document names another', 'https://other.test/oidc/acme', []],
    ['the address of the document itself', `${ISSUER}/.well-known/openid-configuration`, []],
    ['that address with backslashes', `${ISSUER}\\.well-known\\openid-configuration`, []],
  ])('refuses %s: oidc_discovery_failed, nothing stored', async (_name, issuer, codes) => {
    const before = await rowsOf(a);
    const r = await save(a, oidc({ status: 'active' }, { issuer }));
    expect(r.status).toBe(422);
    expect(issues(r)).toEqual(['oidc.issuer:oidc_discovery_failed']);
    expect(await rowsOf(a)).toEqual(before);
    // A refusal of the gate comes before any connection to the address.
    expect(refusedByGate).toEqual(codes);
  });

  /** A gate that answers `meta` for the discovery document and records what is asked after it. */
  const fakeGate = (meta: unknown, status = 200): Egress => ({
    check: (url, policy) => gate.check(url, policy),
    request: async (req, policy) => {
      asked.push({ url: req.url, hosts: policy.hosts });
      expect(policy).toMatchObject({ ports: [443], maxRedirects: 0, timeoutMs: 10_000 });
      const checked = gate.check(req.url, policy);
      if (!checked.ok) throw new Error(checked.code);
      return {
        status,
        headers: { 'content-type': 'application/json', location: 'https://intranet.test/' },
        body: new TextEncoder().encode(JSON.stringify(meta)),
        address: '93.184.216.34',
        ms: 1,
        call: { method: req.method, host: checked.host, path: '/' },
      };
    },
  });
  const meta = {
    issuer: ISSUER,
    authorization_endpoint: `${ISSUER}/authorize`,
    token_endpoint: 'https://other.test/token',
    jwks_uri: 'https://keys.test/jwks',
  };

  it('refuses a document whose endpoints a sign-in could not use, and a redirect', async () => {
    try {
      for (const [bad, status] of [
        [{ ...meta, token_endpoint: 'http://idp.test/token' }, 200],
        [{ ...meta, token_endpoint: 'https://10.0.0.7/token' }, 200],
        [{ ...meta, jwks_uri: 'https://idp.test:8443/jwks' }, 200],
        [{ ...meta, jwks_uri: undefined }, 200],
        [{ ...meta, authorization_endpoint: 'javascript:alert(1)' }, 200],
        [meta, 302],
      ] as const) {
        setEgressForTests(fakeGate(bad, status));
        const r = await save(a, oidc({ status: 'active' }));
        expect(issues(r), JSON.stringify(bad)).toEqual(['oidc.issuer:oidc_discovery_failed']);
      }
      setEgressForTests(fakeGate(meta));
      const c = await saved(a, oidc({ status: 'active' }));
      await remove(a, c.id);
    } finally {
      setEgressForTests(gate);
    }
  });

  it('ssoFetch adds the hosts the document names, and no pattern and no other host', async () => {
    const get = { method: 'GET', headers: {}, body: undefined, redirect: 'manual' } as const;
    try {
      setEgressForTests(fakeGate({ ...meta, userinfo_endpoint: 'https://*.evil.test/me' }));
      const f = ssoFetch(ISSUER);
      // Before the document was read, only the issuer's host.
      await expect(f('https://other.test/token', get)).rejects.toThrow('host_not_allowed');
      const res = await f(`${ISSUER}/.well-known/openid-configuration`, get);
      expect(((await res.json()) as { issuer: string }).issuer).toBe(ISSUER);
      expect((await f('https://other.test/token', get)).status).toBe(200);
      expect(asked.at(-1)?.hosts).toEqual(['idp.test', 'other.test', 'keys.test']);
      await expect(f('https://x.evil.test/me', get)).rejects.toThrow('host_not_allowed');
      // Another issuer's fetch does not share them.
      await expect(ssoFetch(ISSUER)('https://other.test/token', get)).rejects.toThrow();
    } finally {
      setEgressForTests(gate);
    }
  });

  it('carries the later requests of openid-client too (a form with the client secret)', async () => {
    const config = await client.discovery(
      new URL(ISSUER),
      CLIENT_ID,
      undefined,
      client.ClientSecretPost(SECRET),
      { [client.customFetch]: ssoFetch(ISSUER), execute: [client.enableNonRepudiationChecks] },
    );
    // The stand-in knows the client and refuses the code: the request arrived whole.
    await expect(
      client.authorizationCodeGrant(
        config,
        new URL('https://acme.example.test/api/sso/oidc/callback?code=none&state=s'),
        { expectedState: 's', pkceCodeVerifier: client.randomPKCECodeVerifier() },
      ),
    ).rejects.toMatchObject({ error: 'invalid_grant' });
    expect(asked.map((r) => r.url)).toEqual([
      `${ISSUER}/.well-known/openid-configuration`,
      `${ISSUER}/token`,
    ]);
  });
});

describe('the events', () => {
  it('every way out of active writes disabled, every way in activated, nothing else does', async () => {
    let c = await saved(a, saml());
    expect(await topics(a, c.id)).toEqual(['save']);
    const to = (status: string) =>
      topicsOf(a, c.id, async () => {
        c = await change(a, c, { status });
      });
    expect(await to('disabled')).toEqual(['save']);
    expect(await to('active')).toEqual(['activated', 'save']);
    expect(await to('active')).toEqual(['save']);
    expect(await to('draft')).toEqual(['disabled', 'save']);
    expect(await to('active')).toEqual(['activated', 'save']);
    expect(await to('disabled')).toEqual(['disabled', 'save']);
    // Removed while disabled, then removed while active.
    expect(await topicsOf(a, c.id, () => remove(a, c.id))).toEqual(['remove']);
    const live = await saved(a, saml({ status: 'active' }));
    expect((await topics(a, live.id)).sort()).toEqual(['activated', 'save']);
    await link(a, live.id);
    expect(await topicsOf(a, live.id, () => remove(a, live.id))).toEqual(['disabled', 'remove']);
    expect(await links(a, live.id)).toEqual([0, 0]);
    expect(await getConnection(a.db, live.id)).toBeNull();
    expect((await auditOf(a, live.id)).at(-1)).toMatchObject({
      action: 'sso.connection.remove',
      detail: { identitiesRemoved: 1, linkCodesRemoved: 1 },
    });
  });

  it.each([
    ['the issuer', oidc, { oidc: { issuer: `${IDP}/oidc/next`, clientId: CLIENT_ID } }],
    ['the client id', oidc, { oidc: { issuer: ISSUER, clientId: 'client-2' } }],
    ['the entity id', saml, saml({}, { entityId: 'urn:next' })],
    ['the sign-on address', saml, saml({}, { ssoUrl: `${IDP}/saml/next` })],
    ['the certificates', saml, saml({}, { certificates: [CERT, CERT_2] })],
  ])(
    'a change of %s unlinks everybody of that connection and writes disabled',
    async (_name, make, over) => {
      const c = await saved(a, make({ status: 'active' }));
      const other = await saved(a, saml());
      await link(a, c.id);
      await link(a, other.id);
      // What does not define who a subject is leaves the links.
      const same = await change(a, c, { name: 'Renamed', claimMap: { email: 'upn' }, jit: false });
      expect(await links(a, c.id)).toEqual([1, 1]);
      const part = make === oidc ? { oidc: over.oidc } : { saml: over.saml };
      expect(await topicsOf(a, c.id, () => change(a, same, part))).toEqual(['disabled', 'save']);
      expect(await links(a, c.id)).toEqual([0, 0]);
      expect(await links(a, other.id)).toEqual([1, 1]);
      expect((await auditOf(a, c.id)).at(-1)?.detail).toMatchObject({
        identityChanged: true,
        identitiesRemoved: 1,
        linkCodesRemoved: 1,
      });
      await remove(a, c.id);
      await remove(a, other.id);
    },
  );

  it('the same certificates in another order are no change of the identity provider', async () => {
    const c = await saved(a, saml({}, { certificates: [CERT, CERT_2] }));
    await link(a, c.id);
    const again = saml({}, { certificates: [CERT_2, `  ${CERT}\n`, CERT] }).saml;
    expect(await topicsOf(a, c.id, () => change(a, c, { saml: again }))).toEqual(['save']);
    expect(await links(a, c.id)).toEqual([1, 1]);
    await remove(a, c.id);
  });

  it("the job ends the tenant's own single sign-on sessions and no other session", async () => {
    await runJobsUntilIdle({ tenantIds: [a.tenantId, b.tenantId] });
    const c = await saved(a, saml({ status: 'active' }));
    await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    const session = async (w: Workspace, tenantId: string | null, methods: string[]) => {
      const id = newId();
      await platformSql(
        `insert into auth.session (id, expires_at, token, created_at, updated_at, user_id,
                                   tenant_id, methods)
         values ($1::uuid, now() + interval '1 hour', $2, now(), now(), $3::uuid, $4::uuid,
                 string_to_array($5, ','))`,
        [id, `sso-connections-${id}`, w.members.viewer.userId, tenantId, methods.join(',')],
      );
      return id;
    };
    const ssoOfA = await session(a, a.tenantId, ['sso']);
    const kept = [
      await session(a, a.tenantId, ['email-code']),
      await session(a, null, ['email-code']),
      await session(b, b.tenantId, ['sso']),
    ];
    const left = async () =>
      (
        await platformSql<{ id: string }>(
          'select id::text as id from auth.session where id = any($1::uuid[]) order by id',
          [[ssoOfA, ...kept]],
        )
      ).map((r) => r.id);
    expect(await left()).toEqual([ssoOfA, ...kept].sort());
    await change(a, c, { status: 'disabled' });
    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId, b.tenantId] });
    expect(
      ran.filter((r) => r.job === 'on.sso.connection.disabled').map((r) => [r.tenantId, r.outcome]),
    ).toEqual([[a.tenantId, 'done']]);
    expect(await left()).toEqual([...kept].sort());
    // The admin who switched it off is still signed in.
    expect((await call(a, 'signin.ssoRemove', { id: c.id })).status).toBe(200);
  });
});

describe('an id in capitals', () => {
  it('is the same connection: the events and the audit row name it as it is stored', async () => {
    const c = await saved(a, saml({ status: 'active' }));
    expect((await remove(a, c.id.toUpperCase())).status).toBe(200);
    expect((await topics(a, c.id)).sort()).toEqual(['activated', 'disabled', 'remove', 'save']);
    expect((await auditOf(a, c.id)).at(-1)?.action).toBe('sso.connection.remove');
  });
});

describe('who may use the procedures', () => {
  const calls = (id: string): [string, unknown][] => [
    ['signin.ssoList', undefined],
    ['signin.ssoSave', oidc()],
    ['signin.ssoSave', { ...oidc(), id, version: 1 }],
    ['signin.ssoRemove', { id }],
  ];

  it('needs the feature signin.sso and the grant manageMembers', async () => {
    const c = await saved(a, oidc());
    for (const [path, input] of calls(c.id)) {
      expect((await call(n, path, input)).status, path).toBe(404);
      expect((await call(a, path, input, a.members.viewer.session)).status, path).toBe(403);
    }
    expect(await rowsOf(n)).toEqual([]);
    expect((await getConnection(a.db, c.id))?.version).toBe(1);
    await remove(a, c.id);
  });

  it('the writes need a sign-in no older than 15 minutes, the list does not', async () => {
    const c = await saved(a, oidc());
    const old = await signInAs(a.members.admin.email, a.host);
    const token = decodeURIComponent(/session_token=([^;]+)/.exec(old.cookie)?.[1] ?? '');
    await platformSql(
      `update auth.session set authenticated_at = now() - interval '2 hours',
                               created_at = now() - interval '2 hours' where token = $1`,
      [token.split('.')[0]],
    );
    for (const [path, input] of calls(c.id)) {
      const r = await call<ErrorBody>(a, path, input, old);
      if (path === 'signin.ssoList') expect(r.status).toBe(200);
      else {
        expect(r.status, path).toBe(403);
        expect(r.data).toMatchObject({ code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } });
      }
    }
    expect(await rowsOf(a)).toHaveLength(1);
    await remove(a, c.id);
  });

  it("another tenant's connection is NOT_FOUND and stays as it is; so is an id that is none", async () => {
    const c = await saved(b, oidc({ status: 'active' }));
    await link(b, c.id);
    const before = await rowsOf(b);
    for (const id of [c.id, newId(), 'no id']) {
      expect((await save(a, { ...oidc(), id, version: 1 })).status, id).toBe(404);
      expect((await remove(a, id)).status, id).toBe(404);
    }
    expect(await rowsOf(b)).toEqual(before);
    expect(await links(b, c.id)).toEqual([1, 1]);
    expect((await list(a)).connections).toEqual([]);
  });
});
