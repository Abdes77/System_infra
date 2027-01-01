// K1, track TS7B: the regions. This file is the track's isolation file; each case's title starts
// `regions:`. The shared test database has only `eu` open. Signups and tenants of this file only.
// The cases of the pool guard (TS7BS12), of the scheduled call (TS7BS13) and of the requests that
// reach the wrong deployment (TS7BS16) have two regions of their own (`twoRegions`); the clients of
// the database driver and the queues are recorded, so a case sees every statement a request asked.
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigObject,
  effectiveConfig,
  toSchemaView,
} from '@erp/config';
import { commitVersion, loadConfigInput } from '@erp/config/server';
import {
  getTenantDb,
  type PlatformApi,
  PlatformApiError,
  platformApi,
  WrongRegionError,
  withCrossRegion,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, type SqlRunner, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { brandingColors, designDefault } from '../../../../apps/client/server/index.ts';
import { signature as stripeSignature } from '../../../../tools/stripe-mock/server.mjs';
import { recorded, resetRecorded } from '../../../db/test/regions/recording.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import { mockHostedDomains } from '../../src/adapters/hosting.ts';
import { mintApiKey } from '../../src/api-keys/format.ts';
import { AUTH_ALLOWED, AUTH_BASE_PATH } from '../../src/auth/allow-list.ts';
import { findOrCreateUser, isMember } from '../../src/auth/index.ts';
import { sealSecrets } from '../../src/connectors/index.ts';
import { OAUTH_CALLBACK_PATH, OAUTH_FINISH_PATH } from '../../src/connectors/oauth/redirect.ts';
import { oauthStateOwner } from '../../src/connectors/oauth/start.ts';
import { newState, stateHash } from '../../src/connectors/oauth/state.ts';
import { bindInbox, publishedSchema } from '../../src/inbox/binding.ts';
import { sealChannelSecrets } from '../../src/inbox/channels/secrets.ts';
import { signTestWebhook, type TestWebhookBody } from '../../src/inbox/channels/test/webhook.ts';
import { META_SIGNATURE_HEADER, metaSignature } from '../../src/inbox/meta/signature.ts';
import {
  generateWidgetKey,
  newWidgetSigningSecret,
  WIDGET_ROUTE_KIND,
  WIDGET_SECRET_NAME,
} from '../../src/inbox/widget/connection.ts';
import type { AppEnv } from '../../src/middleware/context.ts';
import { portalDomain } from '../../src/portal/domain.ts';
import { PORTAL_LINK_HEADER } from '../../src/portal/rate.ts';
import { portalRoutes } from '../../src/portal/routes/index.ts';
import { newPortalToken, portalTokenHash } from '../../src/portal/session.ts';
import { provision } from '../../src/provision.ts';
import { EMAIL_EVENTS_PATH } from '../../src/routes/email-events.ts';
import { INBOX_META_HOOK_PATH, INBOX_TEST_HOOK_PATH } from '../../src/routes/inbox-hooks.ts';
import {
  INBOX_WIDGET_MESSAGES_PATH,
  INBOX_WIDGET_SESSION_PATH,
} from '../../src/routes/inbox-widget.ts';
import { type RouteModule, routes } from '../../src/routes/index.ts';
import { PAYMENTS_HOOK_PATH } from '../../src/routes/payments-hook.ts';
import { SCHEDULE_CALENDLY_HOOK_PATH } from '../../src/routes/schedule-hooks.ts';
import { SSO_START_PATH } from '../../src/routes/sso.ts';
import { calendlyBoxOwner, newCalendlyRouteKey } from '../../src/schedule/calendly.ts';
import { SCIM_PATH } from '../../src/scim/errors.ts';
import { createScimToken } from '../../src/scim/tokens.ts';
import { type SsoConnection, saveSsoConnection } from '../../src/sso/connections.ts';
import { OIDC_CALLBACK_PATH } from '../../src/sso/oidc.ts';
import { SAML_ACS_PATH, SAML_METADATA_PATH } from '../../src/sso/saml.ts';
import { encodeSsoState, SSO_SAML_COOKIE, SSO_STATE_COOKIE } from '../../src/sso/state.ts';
import { STANDIN_CONNECT_WEBHOOK_SECRET } from '../../src/tenant-payments/config.ts';
import {
  portalApp,
  portalSignIn,
  postFakeEmailEvent,
  seedPortalUser,
  seedTenant,
  signInAs,
  type TestApp,
  testApp,
} from '../../src/testing.ts';
import { uniqueGraphId } from '../inbox/support.ts';
import { inboundMessage as whatsappMessage } from '../inbox/whatsapp/fixtures.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { NOTHING, runCron, touched } from '../regions/cron-run.ts';
import {
  clientSessions,
  deployWithMockHosting,
  providerHosting,
  tablesNaming,
} from '../regions/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';
import { calendlyOtherDelivery, calendlySignatureHeader } from '../schedule/calendly-fixtures.ts';
import { CALENDLY_SIGNATURE_HEADER } from '../schedule/calendly-support.ts';
import { ensureCrmTemplate, ensureStandardPlan, startSignup } from '../signup/support.ts';
import { IDP, pem } from '../sso/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { handoffTicket, handoffUsed, sessionRows } from '../workspace/support.ts';
import { portalContractProcedures, tenantProcedures } from './registry.ts';

vi.mock('postgres', async (importOriginal) =>
  (await import('../../../db/test/regions/recording.ts')).recordPostgres(
    await importOriginal<{ default: unknown }>(),
  ),
);
vi.mock('@erp/db/queue', async (importOriginal) =>
  (await import('../../../db/test/regions/recording.ts')).recordQueues(
    await importOriginal<typeof import('@erp/db/queue')>(),
  ),
);

/** The tenant database `createTestTenant`, and so `seedTenant`, places a tenant in. */
const place = vi.hoisted(() => ({ database: 'main' }));
vi.mock('@erp/db/testing', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/testing')>();
  return {
    ...real,
    createTestTenant: (opts?: Parameters<typeof real.createTestTenant>[0]) =>
      // The databases of two regions have no generated table for the sample type of `pnpm test:moved`.
      real.createTestTenant({ database: place.database, ...opts, placement: 'shared' }),
  };
});

const api: PlatformApi = platformApi('client');
const DENIED = '42501';
/** A started signup and a provisioned one, as the signup flow makes them. */
let started: string;
let provisioned: string;

const migrator = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Every column of the two signups of this file. */
const signupRows = () =>
  migrator(
    'select to_jsonb(s) as row from platform.signups s where s.id = any($1::uuid[]) order by s.id',
    [`{${started},${provisioned}}`],
  );
const regionRows = () =>
  migrator('select to_jsonb(r) as row from platform.regions r order by r.id');

/** The error a call is refused with: the platform code, else the SQLSTATE; or 'resolved'. */
const refusal = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => 'resolved',
    (e: { code?: string }) =>
      e instanceof PlatformApiError ? `PlatformApiError ${e.code}` : String(e.code ?? e),
  );

afterAll(removeSupportStaff);

beforeAll(async () => {
  // Its plan exists once a test tenant does.
  const { tenantId } = await createTestTenant();
  const [plan] = await migrator('select plan_key from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  const make = async (): Promise<{ id: string; subdomain: string }> => {
    const id = newId();
    const subdomain = `rg${id.replaceAll('-', '').slice(-14)}`;
    await api.signup_create({
      id,
      email: `${subdomain}@example.test`,
      userId: newId(),
      companyName: 'Regions',
      subdomain,
      planKey: String(plan?.plan_key),
      seats: 1,
    });
    return { id, subdomain };
  };
  started = (await make()).id;
  const second = await make();
  provisioned = second.id;
  await api.signup_mark_paid(provisioned);
  await api.provision_tenant(provisioned, newId(), newId(), `${second.subdomain}.erp.test`);
});

describe('the regions, as erp_client', () => {
  it('regions: signup_set_region refuses a closed region, ca, an unknown region, a provisioned signup and an unknown signup, and changes nothing', async () => {
    const before = [await signupRows(), await regionRows()];
    expect(before[0]).toHaveLength(2);
    const set = (id: string, region: string | null) =>
      refusal(api.signup_set_region(id, region as string));
    for (const region of ['na', 'ca', 'zz', 'EU', '', null]) {
      expect(await set(started, region), String(region)).toBe('PlatformApiError REGION_CLOSED');
    }
    expect(await set(provisioned, 'eu')).toBe('PlatformApiError SIGNUP_PROVISIONED');
    expect(await set(provisioned, 'na')).toBe('PlatformApiError SIGNUP_PROVISIONED');
    expect(await set(newId(), 'eu')).toBe('PlatformApiError SIGNUP_NOT_FOUND');
    expect([await signupRows(), await regionRows()]).toEqual(before);
  });

  it('regions: regions_open tells a client the ids of the open regions and nothing else; the table and serving_region are closed to it', async () => {
    const client = (text: string) => withConn('client', 'platform', (c) => c.query(text));
    expect(await client('select * from platform_api.regions_open()')).toEqual([{ id: 'eu' }]);
    const before = await regionRows();
    for (const text of [
      'select id from platform.regions',
      `insert into platform.regions (id, serving_region, open) values ('zz', 'eu', true)`,
      'update platform.regions set open = true',
      'delete from platform.regions',
      `select platform.serving_region('ca')`,
    ]) {
      expect(await refusal(client(text)), text).toBe(DENIED);
    }
    // Called, the helper fails at the table it reads as well: its own grant is asked by name.
    expect(
      await migrator(
        `select has_function_privilege('erp_client', 'platform.serving_region(text)', 'execute') as may`,
      ),
    ).toEqual([{ may: false }]);
    // The admin role reads the table; it opens no region either.
    expect(
      await refusal(
        withConn('admin', 'platform', (c) => c.query('update platform.regions set open = true')),
      ),
    ).toBe(DENIED);
    expect(await regionRows()).toEqual(before);
  });
});

describe('the regions, as a signed-in user of the signup page', () => {
  it('regions: signup.regions names only open regions, and signup.start with a closed one is VALIDATION and leaves no signup', async () => {
    const email = `${unique('rg-user')}@example.test`;
    await findOrCreateUser(email);
    const client = testApp().as(await signInAs(email, APP_HOST), APP_HOST);
    const offered = await client.call('signup.regions');
    expect(offered.status).toBe(200);
    expect(offered.data).toEqual({ regions: [{ id: 'eu', default: true }] });
    for (const region of ['na', 'ca', 'zz', '']) {
      const res = await client.call('signup.start', {
        workspaceName: 'Regions',
        subdomain: unique('rg'),
        region,
      });
      expect(res.status, region).toBe(422);
      expect(res.data, region).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'region', code: 'region_closed' }] },
      });
    }
    expect(await migrator('select id from platform.signups where email = $1', [email])).toEqual([]);
  });
});

/** The two regions of the cases below; every tenant in them is of this file. */
let regions: TwoRegions;
beforeAll(async () => {
  regions = await twoRegions();
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  vi.unstubAllEnvs();
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

describe('the databases of another region, as erp_client in an eu process', () => {
  beforeAll(async () => {
    deployWithMockHosting(regions, 'eu');
    await ensureStandardPlan();
    await ensureCrmTemplate();
  }, SCRATCH_TIMEOUT_MS);

  beforeEach(() => {
    deployWithMockHosting(regions, 'eu');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  async function paidForNa() {
    const signup = await startSignup();
    await platformApi().signup_set_region(signup.id, 'na');
    await platformApi().signup_mark_paid(signup.id);
    return signup;
  }
  const read = (tenantId: string) =>
    getTenantDb(tenantId).read(async (tx) => tx.query('select tenant_id from tenant.config_state'));

  it('regions: getTenantDb of a na tenant throws without a connection to its database, also beside a running provisioning', async () => {
    const other = await regions.createTenant('na');
    await expect(read(other.tenantId)).rejects.toBeInstanceOf(WrongRegionError);
    expect(clientSessions(regions.naDatabase)).toEqual([]);

    // Provisioning is held while it asks the hosting: it has its connection to `na1` by then.
    let release = (status: number): void => void status;
    const held = new Promise<number>((resolve) => {
      release = resolve;
    });
    let asked = (): void => {};
    const waiting = new Promise<void>((resolve) => {
      asked = resolve;
    });
    providerHosting(() => {
      asked();
      return held;
    });
    const signup = await paidForNa();
    const running = provision(signup.id);
    await waiting;
    const [made] = await regions.sql<{ id: string }>(
      'platform',
      'select id::text as id from platform.tenants where subdomain = $1',
      [signup.subdomain],
    );
    const sessions = clientSessions(regions.naDatabase);
    expect(sessions).not.toEqual([]);
    for (const tenantId of [other.tenantId, String(made?.id)]) {
      await expect(read(tenantId)).rejects.toBeInstanceOf(WrongRegionError);
    }
    // No connection more, and no statement on the one that is there.
    expect(clientSessions(regions.naDatabase)).toEqual(sessions);
    release(200);
    expect((await running).tenantId).toBe(made?.id);
    await expect(read(String(made?.id))).rejects.toBeInstanceOf(WrongRegionError);
  });

  it('regions: withCrossRegion opens no database of the eu for a na process, and in the eu lets nothing pass beside its function', async () => {
    const { tenantId: euTenant } = await regions.createTenant('eu');
    const { tenantId: naTenant } = await regions.createTenant('na');
    const scoped = (id: string) => withCrossRegion('provision', () => read(id));
    deployWithMockHosting(regions, 'na');
    resetRecorded();
    await expect(scoped(euTenant)).rejects.toThrow('only the control plane');
    await expect(read(euTenant)).rejects.toBeInstanceOf(WrongRegionError);
    expect(touched(regions, 'eu')).toEqual(NOTHING);

    deployWithMockHosting(regions, 'eu');
    resetRecorded();
    let end = (): void => {};
    const held = withCrossRegion('provision', () => new Promise<void>((ok) => (end = ok)));
    await expect(read(naTenant)).rejects.toBeInstanceOf(WrongRegionError);
    end();
    await held;
    expect(touched(regions, 'na')).toEqual(NOTHING);
    // What provisioning itself asks is answered, and seen by the probe.
    expect(await scoped(naTenant)).toEqual([]);
    expect(touched(regions, 'na').asked).toBeGreaterThan(0);
  });

  it('regions: a na signup is provisioned in a na database and on the na project, and no table of main names its tenant', async () => {
    const { tenantId, host } = await provision((await paidForNa()).id);
    const placed = await regions.sql(
      'platform',
      `select t.region, d.region as database_region from platform.tenants t
         join platform.databases d on d.id = t.database_id where t.id = $1::uuid`,
      [tenantId],
    );
    expect(placed).toEqual([{ region: 'na', database_region: 'na' }]);
    expect(mockHostedDomains('client', 'na')).toEqual([host]);
    expect(mockHostedDomains('client', 'eu')).toEqual([]);
    expect(tablesNaming(regions.euDatabase, tenantId)).toEqual([]);
    // The probe sees what is there.
    expect(tablesNaming(regions.naDatabase, tenantId)).toContain('tenant.config_state');
  });

  it('regions: a sweep names no tenant of the other region, and one whole cron run of either touches neither its database nor its cursors and notices', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const ids = { eu: [] as string[], na: [] as string[] };
    for (const region of ['eu', 'na'] as const) {
      for (let i = 0; i < 2; i += 1) {
        const { tenantId } = await regions.createTenant(region);
        // Past due: the next billing sweep that serves it hands on a notice.
        await regions.sql(
          'platform',
          'insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, now())',
          [tenantId],
        );
      }
      const rows = await regions.sql<{ id: string }>(
        'platform',
        `select id::text as id from platform.tenants
          where region = $1 and status = 'active' order by id`,
        [region],
      );
      ids[region] = rows.map((row) => row.id);
    }
    for (const region of ['eu', 'na'] as const) {
      expect(await platformApi().sweep_region_tenants(region, null, 500)).toEqual(ids[region]);
    }

    const cursors = async (region: 'eu' | 'na') =>
      regions.sql(
        'platform',
        `select name, cursor from platform.job_cursors
          where name !~ ':' and (name like '%.na') = $1 order by name`,
        [region === 'na'],
      );
    const noticed = async (region: 'eu' | 'na') =>
      regions.sql(
        'platform',
        `select tenant_id::text as tenant, attempts, claimed_at from platform.billing_notices
          where tenant_id = any($1::uuid[]) order by 1`,
        [ids[region]],
      );
    for (const [here, there] of [
      ['eu', 'na'],
      ['na', 'eu'],
    ] as const) {
      deployWithMockHosting(regions, here);
      const before = [await cursors(there), await noticed(there)];
      const run = await runCron();
      expect(run).toMatchObject({ done: true, visits: ids[here], drain: { ran: true } });
      expect(touched(regions, there), here).toEqual(NOTHING);
      expect([await cursors(there), await noticed(there)]).toEqual(before);
      expect(await cursors(here)).not.toEqual([]);
      expect(await noticed(here)).toHaveLength(2);
    }
  });
});

type Region = 'eu' | 'na';
/** Which deployment is asked, and whose tenant. */
const EU_ASKED_FOR_NA = ['eu', 'na'] as const;
const NA_ASKED_FOR_EU = ['na', 'eu'] as const;

/** A tenant with a session, a portal and one of each thing an open webhook names. */
interface Side {
  tenantId: string;
  /** `tenant` or `tenant:na1`, for `withConn`. */
  target: 'tenant' | 'tenant:na1';
  subdomain: string;
  /** Its own hostname, its custom domain, its portal's label and its custom portal name. */
  host: string;
  domain: string;
  portalHost: string;
  portalName: string;
  /** Its owner: the user, the address and the `cookie` header of a session on `host`. */
  userId: string;
  email: string;
  cookie: string;
  /** The `cookie` header of a portal user's session on `portalHost`. */
  portalCookie: string;
  /** The token of a public link to one of its records that opens on `portalHost`. */
  portalLink: string;
  /** The provider's id of a message it sent; its test channel; its Calendly link. */
  providerId: string;
  channel: { account: string; secret: string };
  /** Its WhatsApp number; its website chat: the public key and the token of a visitor's session. */
  whatsapp: string;
  widget: { key: string; token: string };
  calendly: { routeKey: string; signingKey: string };
  /** Its connected account at the payment provider. */
  paymentAccount: string;
  /** Its company sign-in (SAML), an API key and the token of its directory. */
  sso: Pick<SsoConnection, 'id' | 'version'>;
  apiKey: string;
  scimToken: string;
}

/** The app secret Meta signs with, and the site the chat of either side stands on. */
const META_SECRET = `meta-${newId()}`;
const WIDGET_SITE = 'https://shop.widget.test';

/** What the client server mounts (apps/client/server/index.ts). */
const deployed: readonly RouteModule[] = [...routes, brandingColors, designDefault];

/** The endpoints, `POST /api/hooks/:hookId`, the modules of `stage` mount, read from the router. */
function endpointsOf<M extends { name: string; stage: string }>(
  modules: readonly M[],
  stage: 'open' | 'host',
  mount: (module: M, app: Hono<never>) => void,
): string[] {
  return modules
    .filter((m) => m.stage === stage)
    .flatMap((m) => {
      const app = new Hono<never>();
      mount(m, app);
      const own = [...new Set(app.routes.map((r) => `${r.method} ${r.path}`))];
      if (own.length === 0) throw new Error(`the route module ${m.name} mounts nothing`);
      return own;
    });
}
const clientEndpoints = (stage: 'open' | 'host') =>
  endpointsOf(deployed, stage, (m, app) => m.mount(app as unknown as Hono<AppEnv>));
const portalEndpoints = () =>
  endpointsOf(portalRoutes, 'host', (m, app) =>
    m.mount(app as never, { startMinMs: 0, sleep: async () => {} }),
  );
const rpcEndpoint = ({ path }: { path: string }) => `POST /api/rpc/${path.replaceAll('.', '/')}`;

/** A request to `endpoint` at `host`, as a page of that host sends it; an id for each parameter. */
function requestTo(
  endpoint: string,
  host: string,
  headers: Record<string, string> = {},
  body = '{}',
): Request {
  const [method, path] = endpoint.split(' ') as [string, string];
  return new Request(`https://${host}${path.replace(/:\w+(\{[^}]*\})?/g, () => newId())}`, {
    method,
    redirect: 'manual',
    headers: { origin: `https://${host}`, 'content-type': 'application/json', ...headers },
    ...(method === 'GET' ? {} : { body }),
  });
}

/** The statements asked since `resetRecorded` that do more than turn a hostname into a tenant. */
const LOOKUP = /\bplatform_api\.(resolve_host|portal_domain_resolve)\(/;
const beyondLookup = (): string[] =>
  recorded.asked.filter((a) => !LOOKUP.test(a.text)).map((a) => `${a.login}: ${a.text}`);

/**
 * Every request is answered exactly as one for a hostname nobody has, and none asked any database
 * for more than the lookup of its hostname.
 */
async function expectUnknownHost(
  app: { fetch(request: Request): Promise<Response> },
  requests: readonly Request[],
  own: string,
): Promise<void> {
  const nobody = own.replace(/^[^.]+/, unique('nobody'));
  const unknown = await app.fetch(requestTo('GET /api/unknown', nobody));
  expect(unknown.status).toBe(404);
  const body = await unknown.text();
  resetRecorded();
  const others: string[] = [];
  for (let i = 0; i < requests.length; i += 8) {
    await Promise.all(
      requests.slice(i, i + 8).map(async (request) => {
        const answer = await app.fetch(request);
        const same = answer.status === 404 && (await answer.text()) === body;
        if (!same || answer.headers.has('set-cookie')) {
          others.push(`${request.method} ${request.url}: ${answer.status}`);
        }
      }),
    );
  }
  expect(others).toEqual([]);
  expect(beyondLookup()).toEqual([]);
}

/** Runs `fn` as the migrator in the tenant's database with the tenant set; committed. */
const inTenant = <T>(side: Side, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn('migrator', side.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [side.tenantId]);
    const result = await fn(c);
    await c.query('commit');
    return result;
  });

/** What a public link needs: a type, the role and the page it shows it by, and its maker's role. */
const LINK = { type: newId(), title: newId(), viewer: newId(), maker: newId(), page: newId() };
const linkObject = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body: { ...body, name: { en: key } } }) as unknown as ConfigObject;
const readsAll = { [LINK.type]: { read: { allow: true } } };
const linkObjects: ConfigObject[] = [
  linkObject(LINK.type, 'record_type', 'x_rg_quote', {
    pluralName: { en: 'x_rg_quote' },
    storage: 'json',
    labelFieldId: LINK.title,
  }),
  linkObject(LINK.title, 'field', 'x_rg_title', { typeId: LINK.type, order: 1, type: 'text' }),
  linkObject(LINK.maker, 'role', 'x_rg_maker', { grants: {}, rules: readsAll }),
  linkObject(LINK.viewer, 'role', 'x_rg_viewer', {
    grants: {},
    rules: readsAll,
    audience: 'portal',
  }),
  {
    id: LINK.page,
    kind: 'page',
    key: 'x_rg_page',
    rev: 1,
    body: {
      title: { en: 'x_rg_page' },
      roles: [LINK.viewer],
      params: [{ name: 'quote', type: 'id', required: true }],
      vars: [],
      root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'x_rg_page' } } },
    },
  } as unknown as ConfigObject,
];

describe('a request that reaches the deployment of another region', () => {
  const sides = {} as Record<Region, Side>;

  /** A public link to a record of the tenant, for a day; its token. */
  async function seedPortalLink(side: Side): Promise<string> {
    const { tenantId } = side;
    const db = getTenantDb(tenantId);
    const actor = { userId: null, staffId: null, requestId: 'regions-link-seed' };
    const schema = toSchemaView(effectiveConfig(await loadConfigInput(tenantId, [])));
    const store = createRecordStore({ db, schema, policy: systemPolicy(), actor });
    const quote = await store.create(LINK.type, { values: { [LINK.title]: 'Quote 7' } });
    const maker = newId();
    await setUserRoles(db, actor, maker, [LINK.maker]);
    const token = newPortalToken();
    await inTenant(side, (c) =>
      c.query(
        `insert into tenant.portal_links
           (tenant_id, id, token_hash, record_type_id, record_id, role_id, page_id, param_name,
            expires_at, created_by)
         values ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid, $6::uuid, $7::uuid, 'quote',
                 now() + interval '1 day', $8::uuid)`,
        [
          tenantId,
          newId(),
          portalTokenHash(token),
          LINK.type,
          quote.id,
          LINK.viewer,
          LINK.page,
          maker,
        ],
      ),
    );
    return token;
  }

  async function seedSide(region: Region): Promise<Side> {
    // Made by the deployment that serves it, in a database of its region.
    deployWithMockHosting(regions, region);
    place.database = region === 'na' ? 'na1' : 'main';
    const email = `${unique('rg-owner')}@example.test`;
    const tenant = await seedTenant({ subdomain: unique('rg'), plan: 'standard', users: [email] });
    const { tenantId, subdomain, host } = tenant;
    await overrideFeatures(tenantId, {
      'inbox.core': true,
      'inbox.test': true,
      'inbox.whatsapp': true,
      'inbox.widget': true,
      'schedule.core': true,
      'schedule.calendly': true,
      'portal.domains': true,
      'portal.links': true,
      // Its sign-in policy lies in its own database, which a hand-off must not open elsewhere.
      'signin.policy': true,
      'signin.sso': true,
      'signin.scim': true,
      'api.keys': true,
    });
    const customer = `${unique('rg-customer')}@example.test`;
    await seedPortalUser({ tenantId, email: customer });
    const portalHost = `${subdomain}.${portalDomain()}`;
    const side: Side = {
      tenantId,
      target: region === 'na' ? 'tenant:na1' : 'tenant',
      subdomain,
      host,
      domain: `${unique('ws')}.example.test`,
      portalHost,
      portalName: `${unique('help')}.example.test`,
      userId: String(tenant.users[email]),
      email,
      cookie: (await signInAs(email, host)).cookie,
      portalCookie: (await portalSignIn(customer, portalHost)).cookie,
      portalLink: '',
      providerId: unique('provider'),
      channel: { account: unique('account-'), secret: `secret-${newId()}` },
      whatsapp: uniqueGraphId(),
      widget: { key: generateWidgetKey(), token: '' },
      calendly: { routeKey: newCalendlyRouteKey(), signingKey: `key-${newId()}` },
      paymentAccount: `acct_${newId().replaceAll('-', '')}`,
      sso: { id: '', version: 0 },
      apiKey: '',
      scimToken: '',
    };
    const names = platformApi();
    await names.domain_request(tenantId, side.domain);
    await names.domain_activate(tenantId, side.domain);
    await names.portal_domain_request(tenantId, side.portalName);
    await names.portal_domain_activate(tenantId, side.portalName);

    // A configuration with the inbox bound, so that a message of the test channel can be staged,
    // and with what a public link shows.
    await ensureCrmTemplate();
    const template = await names.latest_template('crm');
    if (!template) throw new Error('no CRM template is published');
    const db = getTenantDb(tenantId);
    const actor = { userId: null, staffId: null, requestId: 'regions-seed' };
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId: template.templateId, version: template.version }],
      doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: linkObjects },
    });
    await bindInbox(db, actor, await publishedSchema(tenantId));
    side.portalLink = await seedPortalLink(side);

    // What the open routes name: a sent message, a channel of the test kind, a WhatsApp number, a
    // website chat, a Calendly link and an account that takes payments.
    const messageId = newId();
    await names.email_send_note(tenantId, messageId, side.providerId);
    const channelId = newId();
    const { account, secret } = side.channel;
    const channelBox = sealChannelSecrets(
      tenantId,
      { id: channelId, kind: 'test', externalId: account, settings: {} },
      { secret },
    );
    await names.inbox_route_claim(tenantId, 'test', account, channelId);
    const whatsappId = newId();
    await names.inbox_route_claim(tenantId, 'whatsapp', side.whatsapp, whatsappId);
    const widgetId = newId();
    const { key } = side.widget;
    const widgetSettings = { allowedOrigins: [WIDGET_SITE] };
    const widgetBox = sealChannelSecrets(
      tenantId,
      { id: widgetId, kind: 'widget', externalId: key, settings: widgetSettings },
      { [WIDGET_SECRET_NAME]: newWidgetSigningSecret() },
    );
    await names.inbox_route_claim(tenantId, WIDGET_ROUTE_KIND, key, widgetId);
    const { routeKey, signingKey } = side.calendly;
    const connectionId = newId();
    const owner = calendlyBoxOwner({ tenantId, connectionId, routeKey });
    const linkBox = sealSecrets(tenantId, owner, { signingKey });
    await names.schedule_route_claim(tenantId, 'calendly', routeKey, connectionId);
    await migrator(
      `insert into platform.payment_accounts (account_id, tenant_id, provider, state, checked_at)
       values ($1, $2::uuid, 'stripe', 'ready', now())`,
      [side.paymentAccount, tenantId],
    );
    await inTenant(side, async (c) => {
      await c.query(
        `insert into tenant.inbox_channels
           (tenant_id, id, kind, name, external_id, secret_box, secret_names)
         values ($1::uuid, $2::uuid, 'test', 'Test channel', $3, $4::jsonb, array['secret'])`,
        [tenantId, channelId, account, JSON.stringify(channelBox)],
      );
      await c.query(
        `insert into tenant.inbox_channels (tenant_id, id, kind, name, external_id)
         values ($1::uuid, $2::uuid, 'whatsapp', 'WhatsApp', $3)`,
        [tenantId, whatsappId, side.whatsapp],
      );
      await c.query(
        `insert into tenant.inbox_channels
           (tenant_id, id, kind, name, external_id, settings, secret_box, secret_names)
         values ($1::uuid, $2::uuid, 'widget', 'Website chat', $3, $4::jsonb, $5::jsonb, $6::text[])`,
        [
          tenantId,
          widgetId,
          key,
          JSON.stringify(widgetSettings),
          JSON.stringify(widgetBox),
          `{${WIDGET_SECRET_NAME}}`,
        ],
      );
      await c.query(
        `insert into tenant.schedule_calendly (tenant_id, connection_id, route_key, signing_box)
         values ($1::uuid, $2::uuid, $3, $4::jsonb)`,
        [tenantId, connectionId, routeKey, JSON.stringify(linkBox)],
      );
    });
    // Its company sign-in, its directory's token and an API key of a role of the template.
    side.sso = await saveSsoConnection(
      db,
      actor,
      {
        protocol: 'saml',
        name: 'Acme SAML',
        status: 'active',
        saml: { entityId: 'urn:acme', ssoUrl: `${IDP}/saml/sso`, certificates: [pem('cert')] },
      },
      (ids) => [...ids],
    );
    side.scimToken = (await createScimToken(db, actor, 'directory')).token;
    const keyId = newId();
    const { key: apiKey, secretHash, last4 } = mintApiKey(tenantId, keyId);
    side.apiKey = apiKey;
    await inTenant(side, (c) =>
      c.query(
        `insert into tenant.api_keys
           (tenant_id, id, name, role_id, secret_hash, last4, status, created_by)
         values ($1::uuid, $2::uuid, 'Test key', $3::uuid, $4, $5, 'active', $6::uuid)`,
        [tenantId, keyId, ROLE_IDS.viewer, secretHash, last4, side.userId],
      ),
    );
    // A visitor's session on the chat, begun where the tenant is served.
    const begun = await startChat(side, testApp({ routes: deployed }));
    const session = await begun.text();
    expect(begun.status, session).toBe(200);
    side.widget.token = String((JSON.parse(session) as { token?: string }).token);
    return side;
  }

  beforeAll(async () => {
    try {
      sides.eu = await seedSide('eu');
      sides.na = await seedSide('na');
      // Each owner has a workspace in both regions: a hand-off tried in the other one is refused
      // for the tenant it was made for, not for its person.
      for (const [here, there] of [EU_ASKED_FOR_NA, NA_ASKED_FOR_EU]) {
        await migrator(
          `insert into auth.member (id, organization_id, user_id, role, created_at)
           values ($1::uuid, $2::uuid, $3::uuid, 'member', now())`,
          [newId(), sides[here].tenantId, sides[there].userId],
        );
      }
    } finally {
      place.database = 'main';
      vi.unstubAllEnvs();
    }
  }, SCRATCH_TIMEOUT_MS);

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const clientApi = (region: Region): TestApp => {
    deployWithMockHosting(regions, region);
    return testApp({ routes: deployed });
  };

  /** In its own deployment the same session is served, and the probe sees what is asked for it. */
  async function expectServed(region: Region): Promise<void> {
    const side = sides[region];
    const app = clientApi(region);
    resetRecorded();
    const me = await app.as(side, side.host).call('me.get');
    expect(me.status, JSON.stringify(me.data)).toBe(200);
    expect(beyondLookup().join('\n')).toMatch(/auth_session_by_token[\s\S]*usage_add/);
    expect(touched(regions, region).asked).toBeGreaterThan(0);
  }

  /** Every procedure of the contract on the tenant's address, without and with its session. */
  async function everyProcedure([here, there]: readonly [Region, Region]): Promise<void> {
    const side = sides[there];
    const endpoints = tenantProcedures.map(rpcEndpoint);
    expect(endpoints).toContain('POST /api/rpc/records/create');
    const requests = [{}, { cookie: side.cookie }].flatMap((headers) =>
      endpoints.map((endpoint) => requestTo(endpoint, side.host, headers)),
    );
    await expectUnknownHost(clientApi(here), requests, side.host);
    await expectServed(there);
  }

  it('regions: every procedure on the address of a na tenant is 404 in the eu app, with its session too, and asks no database for it', async () => {
    await everyProcedure(EU_ASKED_FOR_NA);
  });

  it('regions: every procedure on the address of an eu tenant is 404 in the na app, with its session too, and asks no database for it', async () => {
    await everyProcedure(NA_ASKED_FOR_EU);
  });

  /** Every host route and sign-in route by every way a hostname names the tenant. */
  async function everyRoute([here, there]: readonly [Region, Region]): Promise<void> {
    const side = sides[there];
    const endpoints = [
      ...clientEndpoints('host'),
      ...AUTH_ALLOWED.map((route) => route.replace(' ', ` ${AUTH_BASE_PATH}`)),
      'POST /api/rpc/records/list',
    ];
    // The list reads the router: a module of each kind is in it.
    expect(endpoints).toEqual(
      expect.arrayContaining([
        'GET /api/handoff/redeem',
        'POST /api/hooks/:hookId',
        'GET /api/branding/colors',
        'POST /api/auth/sign-in/email-otp',
        `GET ${SSO_START_PATH}`,
        `GET ${OIDC_CALLBACK_PATH}/:connectionId`,
        `POST ${SAML_ACS_PATH}`,
        `GET ${SCIM_PATH}/Users`,
      ]),
    );
    const requests = [{}, { cookie: side.cookie }].flatMap((headers) =>
      endpoints.flatMap((endpoint) => [
        requestTo(endpoint, side.host, headers),
        requestTo(endpoint, side.domain, headers),
        requestTo(endpoint, APP_HOST, { ...headers, 'x-tenant': side.subdomain }),
        // The hostname of the tenant with the preview name of one that is served here.
        requestTo(endpoint, side.host, { ...headers, 'x-tenant': sides[here].subdomain }),
      ]),
    );
    await expectUnknownHost(clientApi(here), requests, side.host);
    await expectServed(there);
  }

  it('regions: every host route and sign-in route is 404 for a na tenant in the eu app, by its name, its own domain and a preview name', async () => {
    await everyRoute(EU_ASKED_FOR_NA);
  });

  it('regions: every host route and sign-in route is 404 for an eu tenant in the na app, by its name, its own domain and a preview name', async () => {
    await everyRoute(NA_ASKED_FOR_EU);
  });

  /** Every portal procedure and host route, on the portal's label and its custom name. */
  async function everyPortalEndpoint([here, there]: readonly [Region, Region]): Promise<void> {
    const side = sides[there];
    const endpoints = [...portalContractProcedures.map(rpcEndpoint), ...portalEndpoints()];
    expect(endpoints).toEqual(
      expect.arrayContaining(['POST /api/rpc/portal/me', 'GET /api/portal/bootstrap']),
    );
    expect(endpoints).toContain('POST /api/rpc/portal/linkOpen');
    const link = { [PORTAL_LINK_HEADER]: side.portalLink };
    const requests = [{}, { cookie: side.portalCookie }, link].flatMap((headers) =>
      endpoints.flatMap((endpoint) => [
        requestTo(endpoint, side.portalHost, headers),
        requestTo(endpoint, side.portalName, headers),
        requestTo(endpoint, sides[here].portalHost, { ...headers, 'x-tenant': side.subdomain }),
      ]),
    );
    deployWithMockHosting(regions, here);
    await expectUnknownHost(portalApp(), requests, side.portalHost);

    deployWithMockHosting(regions, there);
    const me = requestTo('POST /api/rpc/portal/me', side.portalHost, { cookie: side.portalCookie });
    expect((await portalApp().fetch(me)).status).toBe(200);
    // The link refused above is a good one: in its own region it opens and names its record.
    for (const endpoint of ['POST /api/rpc/portal/linkOpen', 'POST /api/rpc/portal/me']) {
      const opened = await portalApp().fetch(requestTo(endpoint, side.portalHost, link));
      expect(opened.status, `${endpoint}: ${await opened.clone().text()}`).toBe(200);
    }
  }

  it('regions: every portal procedure and route of a na tenant is 404 in the eu portal app, with a portal session too', async () => {
    await everyPortalEndpoint(EU_ASKED_FOR_NA);
  });

  it('regions: every portal procedure and route of an eu tenant is 404 in the na portal app, with a portal session too', async () => {
    await everyPortalEndpoint(NA_ASKED_FOR_EU);
  });

  const redeemAt = (host: string, token: string, headers: Record<string, string> = {}) =>
    requestTo(`GET /api/handoff/redeem?token=${token}`, host, headers);

  it('regions: a support hand-off for a tenant of the other region opens no session on any address, and writes no staff access', async () => {
    for (const [here, there] of [EU_ASKED_FOR_NA, NA_ASKED_FOR_EU]) {
      const side = sides[there];
      const app = clientApi(here);
      const accesses = () =>
        inTenant(side, (c) =>
          c.query('select id from tenant.staff_access where tenant_id = $1::uuid', [side.tenantId]),
        );
      const sessions = await sessionRows(side.userId);
      const token = await handoffTicket('support', side.userId, side.tenantId);
      const own = [
        redeemAt(side.host, token),
        redeemAt(side.domain, token),
        redeemAt(APP_HOST, token, { 'x-tenant': side.subdomain }),
      ];
      await expectUnknownHost(app, own, side.host);
      const onApp = await app.fetch(redeemAt(APP_HOST, token));
      expect([onApp.status, onApp.headers.getSetCookie()]).toEqual([404, []]);
      // None of these spent it. The host of a tenant served here does, and gives nothing for it.
      expect(await handoffUsed(token)).toBe(false);
      resetRecorded();
      const elsewhere = await app.fetch(redeemAt(sides[here].host, token));
      expect([elsewhere.status, elsewhere.headers.getSetCookie()]).toEqual([404, []]);
      expect(touched(regions, there)).toEqual(NOTHING);
      expect(await handoffUsed(token)).toBe(true);
      expect(await sessionRows(side.userId)).toEqual(sessions);
      expect(await accesses()).toEqual([]);

      const fresh = await handoffTicket('support', side.userId, side.tenantId);
      expect((await clientApi(there).fetch(redeemAt(side.host, fresh))).status).toBe(302);
      expect(await accesses()).toHaveLength(1);
      expect(await sessionRows(side.userId)).toHaveLength(sessions.length + 1);
    }
  });

  it("regions: a member's hand-off to a na tenant leaves the eu platform address as a link only, and opens a session in the na app alone", async () => {
    const side = sides.na;
    const eu = clientApi('eu');
    const member = await signInAs(side.email, APP_HOST);
    const stranger = `${unique('rg-stranger')}@example.test`;
    await findOrCreateUser(stranger);
    const outsider = await signInAs(stranger, APP_HOST);
    const sessions = await sessionRows(side.userId);
    const input = { tenantId: side.tenantId };
    resetRecorded();
    expect((await eu.as(outsider, APP_HOST).call('tenants.handoff', input)).status).toBe(404);
    const made = await eu.as(member, APP_HOST).call('tenants.handoff', input);
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const options = await eu.as(member, APP_HOST).get(`/api/signin/options?workspace=${side.host}`);
    expect(options.status).toBe(200);
    // What the platform address shows a person of their workspaces and devices.
    for (const path of ['tenants.mine', 'signin.account', 'signin.devices']) {
      const shown = await eu.as(member, APP_HOST).call(path);
      expect(shown.status, path).toBe(200);
      if (path === 'tenants.mine') expect(JSON.stringify(shown.data)).toContain(side.tenantId);
    }
    // The platform's normal answer: a link to the tenant's own address, and nothing read there.
    const url = new URL((made.data as { url: string }).url);
    expect([url.host, url.pathname]).toEqual([side.host, '/api/handoff/redeem']);
    expect(touched(regions, 'na')).toEqual(NOTHING);
    const token = String(url.searchParams.get('token'));
    await expectUnknownHost(eu, [redeemAt(side.host, token)], side.host);
    expect(await handoffUsed(token)).toBe(false);
    // On the host of their workspace in the EU another one is spent, and gives nothing for it.
    const second = await eu.as(member, APP_HOST).call('tenants.handoff', input);
    const spent = String(new URL((second.data as { url: string }).url).searchParams.get('token'));
    resetRecorded();
    const elsewhere = await eu.fetch(redeemAt(sides.eu.host, spent));
    expect([elsewhere.status, elsewhere.headers.getSetCookie()]).toEqual([404, []]);
    expect(await handoffUsed(spent)).toBe(true);
    expect(touched(regions, 'na')).toEqual(NOTHING);
    expect(await sessionRows(side.userId)).toEqual(sessions);

    const na = clientApi('na');
    const redeemed = await na.fetch(redeemAt(side.host, token));
    expect(redeemed.status).toBe(302);
    const cookie = redeemed.headers.getSetCookie().map((c) => String(c.split(';')[0]));
    const me = await na.as({ cookie: cookie.join('; ') }, side.host).call('me.get');
    expect(me.status).toBe(200);
    expect(await sessionRows(side.userId)).toHaveLength(sessions.length + 1);
  });

  it('regions: an invitation to a na tenant is accepted on no address of the eu app, and nothing of the tenant is read', async () => {
    const side = sides.na;
    const eu = clientApi('eu');
    const email = `${unique('rg-invited')}@example.test`;
    const userId = await findOrCreateUser(email);
    const invitationId = newId();
    await migrator(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
      [invitationId, side.tenantId, email, side.userId],
    );
    const accept = (host: string, cookie: string) =>
      requestTo(
        'POST /api/auth/organization/accept-invitation',
        host,
        { cookie },
        JSON.stringify({ invitationId }),
      );
    for (const host of [APP_HOST, sides.eu.host]) {
      const { cookie } = await signInAs(email, host);
      resetRecorded();
      expect((await eu.fetch(accept(host, cookie))).status, host).toBe(403);
      expect(touched(regions, 'na'), host).toEqual(NOTHING);
      await expectUnknownHost(eu, [accept(side.host, cookie)], side.host);
    }
    expect(await isMember(side.tenantId, userId)).toBe(false);

    const na = clientApi('na');
    const { cookie } = await signInAs(email, side.host);
    expect((await na.fetch(accept(side.host, cookie))).status).toBe(200);
    expect(await isMember(side.tenantId, userId)).toBe(true);
  });

  /** What an answer tells: its status, its body and where it leads, without a session. */
  async function told(answer: Response) {
    expect(answer.headers.getSetCookie().filter((c) => /session_token=[^;]/.test(c))).toEqual([]);
    return [answer.status, await answer.text(), answer.headers.get('location')];
  }
  const stateOf = (host: string, sso: Side['sso']) => ({
    connectionId: sso.id,
    version: sso.version,
    host,
    state: 'relay',
    requestId: '_request',
    nonce: 'nonce',
    codeVerifier: 'verifier',
    next: '/',
    exp: Math.floor(Date.now() / 1000) + 600,
  });

  it('regions: a company sign-in of a tenant of the other region has no start, no answer and no metadata, and tells nothing an unknown connection would not', async () => {
    for (const [here, there] of [EU_ASKED_FOR_NA, NA_ASKED_FOR_EU]) {
      const side = sides[there];
      const app = clientApi(here);
      const sessions = await sessionRows(side.userId);
      /** Every way in, with sound state cookies of `side`, for the connection `sso`. */
      const ways = (host: string, sso: Side['sso']): Request[] => {
        const state = stateOf(side.host, sso);
        const cookie = [
          `${SSO_STATE_COOKIE}=${encodeSsoState(state)}`,
          `${SSO_SAML_COOKIE}=${encodeSsoState(state, 'saml')}`,
        ].join('; ');
        return [
          requestTo(`GET ${SSO_START_PATH}?connection=${sso.id}`, host),
          requestTo(`GET ${SAML_METADATA_PATH}/${sso.id}`, host),
          requestTo(`GET ${OIDC_CALLBACK_PATH}/${sso.id}?code=code&state=relay`, host, { cookie }),
          requestTo(
            `POST ${SAML_ACS_PATH}`,
            host,
            { cookie, origin: IDP, 'content-type': 'application/x-www-form-urlencoded' },
            'SAMLResponse=PHg%2BPC94Pg%3D%3D&RelayState=relay',
          ),
          requestTo(
            'POST /api/sso/confirm',
            host,
            { cookie },
            `{"id":"${sso.id}","code":"123456"}`,
          ),
        ];
      };
      const own = [side.host, side.domain].flatMap((host) => ways(host, side.sso));
      await expectUnknownHost(app, own, side.host);

      // On the platform's address and on that of a tenant served here: as a connection nobody has.
      const nobodys = { id: newId(), version: side.sso.version };
      for (const host of [APP_HOST, sides[here].host]) {
        const asked = ways(host, side.sso);
        const unknown = ways(host, nobodys);
        resetRecorded();
        for (const [i, request] of asked.entries()) {
          const what = `${request.method} ${request.url}`;
          const answer = await told(await app.fetch(request));
          expect(answer, what).toEqual(await told(await app.fetch(unknown[i] as Request)));
          if (host === APP_HOST) expect(answer[0], what).toBe(404);
        }
        expect(touched(regions, there), host).toEqual(NOTHING);
      }
      // What a sign-in page is told of that workspace at the platform's address.
      resetRecorded();
      const page = await app.fetch(
        requestTo(`GET /api/signin/options?workspace=${side.host}`, APP_HOST),
      );
      expect(await page.json()).toMatchObject({ workspaceMethods: null, sso: [] });
      expect(touched(regions, there)).toEqual(NOTHING);
      expect(await sessionRows(side.userId)).toEqual(sessions);

      // Where the tenant is served the same connection starts, and its metadata is there.
      const home = clientApi(there);
      const [start, metadata] = ways(side.host, side.sso) as [Request, Request];
      const begun = await home.fetch(start);
      expect(begun.status).toBe(302);
      expect(begun.headers.get('location')).toMatch(/^https:\/\/idp\.test\/saml\/sso\?/);
      expect((await home.fetch(metadata)).status).toBe(200);
    }
  });

  it('regions: an API key and a directory token of a tenant of the other region are refused like ones nobody has, and open nothing', async () => {
    const keyUses = (side: Side) =>
      migrator('select calls from platform.api_key_hours where tenant_id = $1::uuid', [
        side.tenantId,
      ]);
    for (const [here, there] of [EU_ASKED_FOR_NA, NA_ASKED_FOR_EU]) {
      const side = sides[there];
      const app = clientApi(here);
      const withBearer = (endpoint: string, host: string, bearer: string, more = {}) =>
        requestTo(endpoint, host, { authorization: `Bearer ${bearer}`, ...more });
      const nobodysKey = mintApiKey(newId(), newId()).key;
      const V1 = 'POST /api/v1/publicApi/self';
      const USERS = `GET ${SCIM_PATH}/Users`;
      const nobody = side.host.replace(/^[^.]+/, unique('nobody'));
      for (const [endpoint, bearer, nobodys] of [
        [V1, side.apiKey, nobodysKey],
        [USERS, side.scimToken, 'x'.repeat(side.scimToken.length)],
      ] as const) {
        // On the tenant's own addresses and by a preview name: as on a hostname nobody has.
        const unknown = await told(await app.fetch(withBearer(endpoint, nobody, bearer)));
        expect(unknown[0]).toBe(404);
        resetRecorded();
        for (const request of [
          withBearer(endpoint, side.host, bearer),
          withBearer(endpoint, side.domain, bearer),
          withBearer(endpoint, APP_HOST, bearer, { 'x-tenant': side.subdomain }),
          withBearer(endpoint, side.host, bearer, { 'x-tenant': sides[here].subdomain }),
        ]) {
          expect(await told(await app.fetch(request)), request.url).toEqual(unknown);
        }
        expect(beyondLookup()).toEqual([]);
        // On the platform's address and on that of a tenant served here.
        for (const [host, status] of [
          [APP_HOST, 404],
          [sides[here].host, 401],
        ] as const) {
          resetRecorded();
          const answer = await told(await app.fetch(withBearer(endpoint, host, bearer)));
          expect(answer[0], `${endpoint} ${host}`).toBe(status);
          expect(answer).toEqual(await told(await app.fetch(withBearer(endpoint, host, nobodys))));
          expect(touched(regions, there)).toEqual(NOTHING);
          expect(recorded.asked.filter((a) => a.text.includes('api_key_usage'))).toEqual([]);
        }
      }
      expect(await keyUses(side)).toEqual([]);

      const home = clientApi(there);
      const self = await home.fetch(withBearer(V1, side.host, side.apiKey));
      expect(self.status).toBe(200);
      expect(await self.json()).toMatchObject({ tenant: { id: side.tenantId } });
      expect((await home.fetch(withBearer(USERS, side.host, side.scimToken))).status).toBe(200);
      expect(await keyUses(side)).toHaveLength(1);
    }
  });

  /** A visitor's browser starts a session on the chat of `side`, on any host. */
  const startChat = ({ widget }: Side, app: TestApp): Promise<Response> =>
    app.fetch(
      requestTo(
        `POST ${INBOX_WIDGET_SESSION_PATH}`,
        APP_HOST,
        { origin: WIDGET_SITE },
        JSON.stringify({ key: widget.key }),
      ),
    );

  /** Meta's one app webhook gets a customer's WhatsApp message to the number of each side. */
  const deliverMeta = (to: readonly Side[], app: TestApp): Promise<Response> => {
    vi.stubEnv('META_APP_SECRET', META_SECRET);
    const bodies = to.map((side) =>
      whatsappMessage(
        'text',
        { text: { body: 'Hello' } },
        { phoneNumberId: side.whatsapp, id: `wamid.${unique('rg')}` },
      ),
    );
    const body = JSON.stringify({
      ...bodies[0],
      entry: bodies.flatMap((one) => one.entry as unknown[]),
    });
    const signed = { [META_SIGNATURE_HEADER]: metaSignature(META_SECRET, body) };
    return app.fetch(requestTo(`POST ${INBOX_META_HOOK_PATH}`, APP_HOST, signed, body));
  };

  /** A signed event about the side's account at the payment provider, of a sale nobody here knows. */
  const deliverPayment = (
    side: Side,
    app: TestApp,
    type = 'checkout.session.completed',
  ): Promise<Response> => {
    const id = newId().replaceAll('-', '');
    const about = type.startsWith('checkout')
      ? { id: `cs_test_${id}`, object: 'checkout.session', client_reference_id: newId() }
      : { id: `obj_${id}`, object: type.split('.')[0] };
    const body = JSON.stringify({
      id: `evt_${id}`,
      object: 'event',
      type,
      account: side.paymentAccount,
      livemode: false,
      created: Math.floor(Date.now() / 1000),
      data: { object: about },
    });
    const signed = { 'stripe-signature': stripeSignature(body, STANDIN_CONNECT_WEBHOOK_SECRET) };
    return app.fetch(requestTo(`POST ${PAYMENTS_HOOK_PATH}`, APP_HOST, signed, body));
  };

  interface Delivery {
    deliver: (side: Side, app: TestApp) => Promise<Response>;
    /** The answer where the tenant is served, and how many messages it stages there. */
    served: number;
    stages: number;
    /** The answer elsewhere; the default is the `404` of an unknown host. */
    elsewhere?: number;
  }

  /** A valid delivery to each open route that names a tenant by what the sender knows. */
  const DELIVERIES: Record<string, Delivery> = {
    [`POST ${EMAIL_EVENTS_PATH}`]: {
      deliver: (side, app) => postFakeEmailEvent('delivered', side.providerId, { app }),
      served: 204,
      stages: 0,
    },
    [`POST ${INBOX_TEST_HOOK_PATH}`]: {
      deliver: ({ channel }, app) => {
        const body = JSON.stringify({
          accountId: channel.account,
          events: [
            {
              type: 'message',
              id: unique('message-'),
              from: { id: unique('sender-') },
              text: 'Hello',
              sentAt: new Date().toISOString(),
            },
          ],
        } satisfies TestWebhookBody);
        const signed = signTestWebhook(channel.secret, body);
        return app.fetch(requestTo(`POST ${INBOX_TEST_HOOK_PATH}`, APP_HOST, signed, body));
      },
      served: 204,
      stages: 1,
    },
    // One body of Meta's can hold parts of many tenants, so the part of a tenant served elsewhere
    // is dropped like that of an account nobody has: a `404` would bring the whole body again.
    [`POST ${INBOX_META_HOOK_PATH}`]: {
      deliver: (side, app) => deliverMeta([side], app),
      served: 200,
      stages: 1,
      elsewhere: 200,
    },
    [`POST ${INBOX_WIDGET_SESSION_PATH}`]: { deliver: startChat, served: 200, stages: 0 },
    [`POST ${INBOX_WIDGET_MESSAGES_PATH}`]: {
      deliver: ({ widget }, app) =>
        app.fetch(
          requestTo(
            `POST ${INBOX_WIDGET_MESSAGES_PATH}`,
            APP_HOST,
            { origin: WIDGET_SITE, authorization: `Bearer ${widget.token}` },
            JSON.stringify({ text: 'Hello' }),
          ),
        ),
      served: 200,
      stages: 1,
    },
    [`GET ${INBOX_WIDGET_MESSAGES_PATH}`]: {
      deliver: ({ widget }, app) =>
        app.fetch(
          requestTo(`GET ${INBOX_WIDGET_MESSAGES_PATH}`, APP_HOST, {
            origin: WIDGET_SITE,
            authorization: `Bearer ${widget.token}`,
          }),
        ),
      served: 200,
      stages: 0,
    },
    // The provider sends the events of every account to each address it knows: another region's are
    // taken and dropped, because an error would bring them again and at last switch the address off.
    [`POST ${PAYMENTS_HOOK_PATH}`]: {
      deliver: (side, app) => deliverPayment(side, app),
      served: 200,
      stages: 0,
      elsewhere: 200,
    },
    [`POST ${SCHEDULE_CALENDLY_HOOK_PATH}`]: {
      deliver: ({ calendly }, app) => {
        const path = SCHEDULE_CALENDLY_HOOK_PATH.replace(':key', calendly.routeKey);
        const body = calendlyOtherDelivery();
        const signature = calendlySignatureHeader(calendly.signingKey, body);
        const headers = { [CALENDLY_SIGNATURE_HEADER]: signature };
        return app.fetch(requestTo(`POST ${path}`, APP_HOST, headers, body));
      },
      served: 204,
      stages: 0,
    },
  };

  const staged = (side: Side) =>
    inTenant(side, (c) =>
      c.query('select message_id from tenant.inbox_messages where tenant_id = $1::uuid', [
        side.tenantId,
      ]),
    );

  it('regions: a signed delivery to every open webhook is 404 for a tenant of the other region, and reaches neither its database nor its rows', async () => {
    // A new open route that takes a POST needs its delivery above (the cron has its own case). A
    // preflight of the website chat is answered before anything is looked up.
    const open = clientEndpoints('open');
    expect(open.filter((endpoint) => !endpoint.startsWith('GET ')).sort()).toEqual(
      [
        'POST /api/internal/cron',
        `OPTIONS ${INBOX_WIDGET_SESSION_PATH}`,
        `OPTIONS ${INBOX_WIDGET_MESSAGES_PATH}`,
        ...Object.keys(DELIVERIES).filter((endpoint) => !endpoint.startsWith('GET ')),
      ].sort(),
    );
    expect(open).toEqual(expect.arrayContaining(Object.keys(DELIVERIES)));
    for (const [here, there] of [EU_ASKED_FOR_NA, NA_ASKED_FOR_EU]) {
      const side = sides[there];
      let expected = 0;
      for (const [path, { deliver, served, stages, elsewhere }] of Object.entries(DELIVERIES)) {
        const app = clientApi(here);
        const before = await staged(side);
        resetRecorded();
        const answer = await deliver(side, app);
        const text = await answer.text();
        expect(answer.status, `${path}: ${text}`).toBe(elsewhere ?? 404);
        if (elsewhere === undefined) {
          expect(JSON.parse(text), path).toMatchObject({ json: { code: 'NOT_FOUND' } });
        } else {
          expect(text, path).toBe('');
        }
        expect(touched(regions, there), path).toEqual(NOTHING);
        expect(await staged(side), path).toEqual(before);
        // The same delivery is good where the tenant is served.
        expect((await deliver(side, clientApi(there))).status, path).toBe(served);
        expected += stages;
      }
      expect(await staged(side)).toHaveLength(expected);
    }
  });

  it('regions: an event of a connected account is dropped where its tenant is not served: no statement in its database, no question to the provider, its account as before', async () => {
    const accounts = () =>
      migrator('select to_jsonb(a) as row from platform.payment_accounts a order by account_id');
    for (const [here, there] of [EU_ASKED_FOR_NA, NA_ASKED_FOR_EU]) {
      const app = clientApi(here);
      const before = await accounts();
      for (const type of [
        'checkout.session.completed',
        'charge.refunded',
        'customer.created',
        // These two are about the account: the provider would be asked, and nobody answers here.
        'account.updated',
        'account.application.deauthorized',
      ]) {
        resetRecorded();
        const answer = await deliverPayment(sides[there], app, type);
        expect([answer.status, await answer.text()], type).toEqual([200, '']);
        expect(touched(regions, there), type).toEqual(NOTHING);
      }
      expect(await accounts()).toEqual(before);
      // Where the tenant is served the same event is looked up in its database.
      resetRecorded();
      expect((await deliverPayment(sides[here], app)).status).toBe(200);
      expect(touched(regions, here).asked).toBeGreaterThan(0);
    }
  });

  it('regions: an event of a closed tenant that settles is worked off where it is served, and dropped elsewhere before its database', async () => {
    const setStatus = (side: Side, status: 'active' | 'closed') =>
      migrator(
        `update platform.tenants
            set status = $2, closed_at = case when $2 = 'closed' then now() end
          where id = $1::uuid`,
        [side.tenantId, status],
      );
    for (const [here, there] of [EU_ASKED_FOR_NA, NA_ASKED_FOR_EU]) {
      const side = sides[there];
      await setStatus(side, 'closed');
      try {
        const elsewhere = clientApi(here);
        resetRecorded();
        for (const type of ['checkout.session.completed', 'charge.refunded', 'account.updated']) {
          const answer = await deliverPayment(side, elsewhere, type);
          expect([answer.status, await answer.text()], type).toEqual([200, '']);
        }
        expect(touched(regions, there)).toEqual(NOTHING);
        const own = clientApi(there);
        resetRecorded();
        expect((await deliverPayment(side, own)).status).toBe(200);
        expect(touched(regions, there).asked).toBeGreaterThan(0);
      } finally {
        await setStatus(side, 'active');
      }
    }
  });

  it('regions: the callback of an OAuth sign-in sends the code of a tenant of the other region on to its own host without opening its database', async () => {
    const app = clientApi('eu');
    const state = newState();
    const side = sides.na;
    const hash = stateHash(state);
    const box = sealSecrets(side.tenantId, oauthStateOwner(hash), {
      verifier: 'v'.repeat(43),
      host: side.host,
    });
    await platformApi().oauth_state_put(hash, side.tenantId, newId(), box);
    const forwarded = async (query: string) => {
      resetRecorded();
      const answer = await app.fetch(
        requestTo(`GET ${OAUTH_CALLBACK_PATH}?state=${state}${query}`, APP_HOST),
      );
      expect(answer.status, query).toBe(302);
      expect(touched(regions, 'na'), query).toEqual(NOTHING);
      const url = new URL(String(answer.headers.get('location')));
      expect(`${url.hostname}${url.pathname}`).toBe(`${side.host}${OAUTH_FINISH_PATH}`);
      expect(url.searchParams.get('state')).toBe(state);
      url.searchParams.delete('state');
      return [...url.searchParams];
    };
    expect(await forwarded('&code=c1')).toEqual([['code', 'c1']]);
    // Which of the two names counts is the connector's word, and only its own region can read it.
    expect(await forwarded('&code=c1&auth_code=a1')).toEqual([
      ['code', 'c1'],
      ['auth_code', 'a1'],
    ]);
    expect(await forwarded('&auth_code=a1')).toEqual([['auth_code', 'a1']]);
    expect(await forwarded('&code=c1&auth_code=a1&auth_code=a2')).toEqual([['code', 'c1']]);
    expect(await forwarded('&error=access_denied')).toEqual([['error', 'oauth_access_denied']]);
  });

  it("regions: one body of Meta's with a part for a tenant of either region lands in the tenant served here alone, and is not asked for again", async () => {
    for (const [here, there] of [EU_ASKED_FOR_NA, NA_ASKED_FOR_EU]) {
      const app = clientApi(here);
      const own = await staged(sides[here]);
      const other = await staged(sides[there]);
      resetRecorded();
      // The part of the other region comes first: it stops nothing that follows.
      const answer = await deliverMeta([sides[there], sides[here]], app);
      expect([answer.status, await answer.text()]).toEqual([200, '']);
      expect(touched(regions, there)).toEqual(NOTHING);
      expect(await staged(sides[here])).toHaveLength(own.length + 1);
      expect(await staged(sides[there])).toEqual(other);
    }
  });
});
